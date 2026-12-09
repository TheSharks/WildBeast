import { randomUUID } from 'node:crypto'
import type { Redis } from 'ioredis'
import { type EpochState, EpochSupersededError } from './epochs.mjs'
import { DEFAULT_LEASE_TTL_MILLIS } from './lifecycle.mjs'

export const DEFAULT_MEMBERSHIP_TTL_MILLIS = 15_000

export interface CoordinatorOptions {
  clusterId: string
  totalShards: number
  /** How long a cluster stays a member without a heartbeat. Default 15s. */
  membershipTtlMillis?: number
  /** Lease TTL; must satisfy the fencing invariant (see lifecycle). */
  leaseTtlMillis?: number
  keyPrefix?: string
  /**
   * The epoch this cluster serves in. Heartbeats then fail once the fleet's
   * active epoch is a different one, and restore the key when Redis lost it.
   * Leave unset for a parked cluster, whose epoch is not active yet.
   */
  serving?: { epochKey: string; state: EpochState }
}

// CHECK: a superseded cluster must never look alive again, and a serving
// fleet must put a lost epoch key back before a joiner bootstraps a new one.
// Entries are kept for the lease TTL, not the membership TTL: promotion
// counts them (see PROMOTE in epochs), and a cluster that stopped
// heartbeating may still run shards until its fence and stop grace are over.
const HEARTBEAT = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
if #KEYS == 2 then
  local active = redis.call('GET', KEYS[2])
  if not active then
    redis.call('SET', KEYS[2], ARGV[3])
  else
    local ok, state = pcall(cjson.decode, active)
    if not ok or type(state) ~= 'table'
      or state.epoch ~= tonumber(ARGV[4])
      or state.totalShards ~= tonumber(ARGV[5]) then
      return 0
    end
  end
end
redis.call('ZADD', KEYS[1], now, ARGV[1])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - tonumber(ARGV[2]))
return 1
`

const RENEW_LEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  redis.call('PEXPIRE', KEYS[1], ARGV[2])
  return 1
end
return 0
`

const RELEASE_LEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`

// Membership (server-time scored) + per-shard leases; leases prevent double-ownership when views diverge.
export class ClusterCoordinator {
  private readonly clusterId: string
  // CHECK: leases belong to one process, not to a cluster id. Two processes
  // sharing an id (a scaled replica, a restart overlapping the old process)
  // would otherwise renew each other's leases and both run every shard.
  private readonly leaseOwner: string
  private readonly totalShards: number
  private readonly membershipTtlMillis: number
  private readonly leaseTtlMillis: number
  private readonly prefix: string
  private readonly serving?: { epochKey: string; state: EpochState }

  public constructor(
    private readonly redis: Redis,
    options: CoordinatorOptions,
  ) {
    this.clusterId = options.clusterId
    this.leaseOwner = `${options.clusterId}:${randomUUID()}`
    this.serving = options.serving
    this.totalShards = options.totalShards
    this.membershipTtlMillis =
      options.membershipTtlMillis ?? DEFAULT_MEMBERSHIP_TTL_MILLIS
    this.leaseTtlMillis = options.leaseTtlMillis ?? DEFAULT_LEASE_TTL_MILLIS
    this.prefix = options.keyPrefix ?? 'wildbeast'
  }

  private key(...parts: Array<string | number>): string {
    return [this.prefix, ...parts].join(':')
  }

  private async serverTimeMillis(): Promise<number> {
    const [seconds, microseconds] = await this.redis.time()
    return Number(seconds) * 1_000 + Math.floor(Number(microseconds) / 1_000)
  }

  // CHECK: fleet must agree on total or guild routing diverges; first cluster wins.
  public async ensureTotalShardsAgreement(): Promise<void> {
    const key = this.key('total_shards')
    await this.redis.set(key, String(this.totalShards), 'NX')
    const agreed = await this.redis.get(key)
    if (agreed !== String(this.totalShards)) {
      throw new Error(
        `Cluster fleet disagrees on total shards: fleet has ${agreed}, this cluster is configured for ${this.totalShards}. ` +
          `Changing the total requires taking the whole fleet down (and deleting ${key}).`,
      )
    }
  }

  public async heartbeat(): Promise<void> {
    const keys = [this.key('clusters')]
    const args = [
      this.clusterId,
      String(Math.max(this.leaseTtlMillis, this.membershipTtlMillis)),
    ]
    if (this.serving) {
      const { epochKey, state } = this.serving
      keys.push(epochKey)
      args.push(
        JSON.stringify({ epoch: state.epoch, totalShards: state.totalShards }),
        String(state.epoch),
        String(state.totalShards),
      )
    }
    const alive = await this.redis.eval(
      HEARTBEAT,
      keys.length,
      ...keys,
      ...args,
    )
    if (alive !== 1) {
      throw new EpochSupersededError(
        `Epoch ${this.serving?.state.epoch} is no longer the fleet's active epoch`,
      )
    }
  }

  public async liveMembers(): Promise<string[]> {
    const now = await this.serverTimeMillis()
    return this.redis.zrangebyscore(
      this.key('clusters'),
      now - this.membershipTtlMillis,
      '+inf',
    )
  }

  public async withdraw(): Promise<void> {
    await this.redis.zrem(this.key('clusters'), this.clusterId)
  }

  public async acquireLease(shardId: number): Promise<boolean> {
    const acquired = await this.redis.set(
      this.key('shard', shardId, 'owner'),
      this.leaseOwner,
      'PX',
      this.leaseTtlMillis,
      'NX',
    )
    return acquired === 'OK'
  }

  // False when this cluster no longer holds the lease.
  public async renewLease(shardId: number): Promise<boolean> {
    const result = await this.redis.eval(
      RENEW_LEASE,
      1,
      this.key('shard', shardId, 'owner'),
      this.leaseOwner,
      String(this.leaseTtlMillis),
    )
    return result === 1
  }

  public async releaseLease(shardId: number): Promise<void> {
    await this.redis.eval(
      RELEASE_LEASE,
      1,
      this.key('shard', shardId, 'owner'),
      this.leaseOwner,
    )
  }

  // The holder's cluster id. Our own id here means another process uses it.
  public async leaseHolder(shardId: number): Promise<string | null> {
    const owner = await this.redis.get(this.key('shard', shardId, 'owner'))
    if (owner === null) return null
    const separator = owner.lastIndexOf(':')
    return separator === -1 ? owner : owner.slice(0, separator)
  }
}
