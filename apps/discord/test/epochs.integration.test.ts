import { silentLogger, waitUntil } from '@thesharks/test-utils'
import { Redis } from 'ioredis'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ClusterCoordinator } from '../src/sharding/coordination.mjs'
import {
  awaitEpochActivation,
  EpochConflictError,
  EpochCoordinator,
  EpochSupersededError,
  epochKeyPrefix,
} from '../src/sharding/epochs.mjs'
import { ShardReconciler } from '../src/sharding/reconciler.mjs'
import { FakeHost } from './helpers.mjs'

// Runs only when REDIS_URL points at a disposable Redis, e.g.:
//   docker run --rm -p 16379:6379 redis:7-alpine
//   REDIS_URL=redis://localhost:16379 pnpm test
const redisUrl = process.env.REDIS_URL

const MEMBERSHIP_TTL = 1_000
// Stands in for the lease TTL: how long a silent cluster still counts.
const DRAIN_AFTER = 1_500
// Joiners in these tests have no serving fleet to wait for.
const NO_GRACE = { bootstrapGraceMillis: 0 }

describe.skipIf(!redisUrl)('EpochCoordinator (integration)', () => {
  let redis: Redis
  const connections: Redis[] = []

  function connect(): Redis {
    const connection = new Redis(redisUrl!)
    connections.push(connection)
    return connection
  }

  beforeEach(async () => {
    redis = connect()
    await redis.flushall()
  })

  afterEach(() => {
    for (const connection of connections) {
      connection.disconnect()
    }
    connections.length = 0
  })

  it('initializes epoch 1 and lets matching totals join as active', async () => {
    const epochs = new EpochCoordinator(redis, { ...NO_GRACE, totalShards: 8 })
    expect(await epochs.resolve()).toEqual({
      state: { epoch: 1, totalShards: 8 },
      role: 'active',
    })

    // A second cluster with the same total joins the same epoch.
    const peer = new EpochCoordinator(connect(), { totalShards: 8 })
    expect(await peer.resolve()).toMatchObject({ role: 'active' })
  })

  it('converges five simultaneous auto bootstraps with different recommendations', async () => {
    let arrived = 0
    let release!: () => void
    const barrier = new Promise<void>((resolve) => {
      release = resolve
    })
    const results = await Promise.all(
      [8, 10, 12, 14, 16].map((total) =>
        new EpochCoordinator(connect(), {
          ...NO_GRACE,
          totalShards: 'auto',
          recommendedShards: async () => {
            if (++arrived === 5) release()
            await barrier
            return total
          },
        }).resolve(),
      ),
    )
    expect(arrived).toBe(5)
    for (const result of results) {
      expect(result).toEqual(results[0])
      expect(result).toMatchObject({ role: 'active', state: { epoch: 1 } })
    }
    expect(await redis.get('wildbeast:epoch:pending')).toBeNull()
  })

  it('joins the stored total without fetching a newer recommendation', async () => {
    await new EpochCoordinator(redis, { ...NO_GRACE, totalShards: 8 }).resolve()
    const recommendedShards = vi.fn(async () => 10)
    await expect(
      new EpochCoordinator(connect(), {
        totalShards: 'auto',
        recommendedShards,
      }).resolve(),
    ).resolves.toEqual({
      role: 'active',
      state: { epoch: 1, totalShards: 8 },
    })
    expect(recommendedShards).not.toHaveBeenCalled()
    expect(await redis.get('wildbeast:epoch:pending')).toBeNull()
  })

  it('keeps an auto joiner on the active epoch while a proposal is pending', async () => {
    const { state: active } = await new EpochCoordinator(redis, {
      ...NO_GRACE,
      totalShards: 16,
    }).resolve()
    // One replica with a stale explicit total keeps proposing 8 shards.
    const stale = await new EpochCoordinator(connect(), {
      totalShards: 8,
    }).resolve()
    expect(stale.role).toBe('pending')
    const recommendedShards = vi.fn(async () => 32)
    const peer = new EpochCoordinator(connect(), {
      totalShards: 'auto',
      recommendedShards,
    })
    expect(await peer.resolve()).toEqual({ role: 'active', state: active })
    expect(recommendedShards).not.toHaveBeenCalled()
    expect(await redis.get('wildbeast:epoch:pending')).toBe(
      JSON.stringify(stale.state),
    )
  })

  it('makes a parked auto joiner rejoin once the active key is back', async () => {
    const { state: active } = await new EpochCoordinator(redis, {
      ...NO_GRACE,
      totalShards: 8,
    }).resolve()
    const oldMember = new ClusterCoordinator(connect(), {
      clusterId: 'old-cluster',
      keyPrefix: epochKeyPrefix(1),
    })
    await oldMember.heartbeat()
    await new EpochCoordinator(connect(), { totalShards: 16 }).resolve()
    await redis.del('wildbeast:epoch')
    const peer = new EpochCoordinator(connect(), { totalShards: 'auto' })
    const parked = await peer.resolve()
    expect(parked.role).toBe('pending')

    // The serving fleet restores the key: the auto joiner must not drive the
    // proposal any further.
    await redis.set('wildbeast:epoch', JSON.stringify(active))
    await expect(peer.tryPromote(parked.state)).rejects.toThrow(
      /Restart this cluster to rejoin the active epoch/,
    )
    await oldMember.withdraw()
    await expect(peer.tryPromote(parked.state)).rejects.toBeInstanceOf(
      EpochConflictError,
    )
    expect(await peer.activeEpoch()).toEqual(active)
    expect(await peer.resolve()).toEqual({ role: 'active', state: active })
  })

  it('keeps an auto joiner parked on a proposal when the active key is missing', async () => {
    await new EpochCoordinator(redis, { ...NO_GRACE, totalShards: 8 }).resolve()
    const migration = await new EpochCoordinator(redis, {
      totalShards: 16,
    }).resolve()
    await redis.del('wildbeast:epoch')
    const recommendedShards = vi.fn(async () => 32)
    expect(
      await new EpochCoordinator(connect(), {
        totalShards: 'auto',
        recommendedShards,
      }).resolve(),
    ).toEqual(migration)
    expect(recommendedShards).not.toHaveBeenCalled()
    expect(await redis.get('wildbeast:epoch')).toBeNull()
  })

  it('adopts an epoch created while Discord was being queried', async () => {
    const peer = new EpochCoordinator(connect(), {
      ...NO_GRACE,
      totalShards: 'auto',
      recommendedShards: async () => {
        await new EpochCoordinator(redis, {
          ...NO_GRACE,
          totalShards: 8,
        }).resolve()
        await new EpochCoordinator(redis, { totalShards: 16 }).resolve()
        return 32
      },
    })
    await expect(peer.resolve()).resolves.toEqual({
      role: 'active',
      state: { epoch: 1, totalShards: 8 },
    })
  })

  it.each([0, -1, 1.5, Number.NaN])(
    'does not persist invalid recommendation %s',
    async (total) => {
      await expect(
        new EpochCoordinator(redis, {
          totalShards: 'auto',
          recommendedShards: async () => total,
        }).resolve(),
      ).rejects.toThrow(/positive integer/)
      expect(await redis.get('wildbeast:epoch')).toBeNull()
    },
  )

  it('leaves Redis untouched when the recommendation request fails', async () => {
    await expect(
      new EpochCoordinator(redis, {
        totalShards: 'auto',
        recommendedShards: async () => {
          throw new Error('Discord unavailable')
        },
      }).resolve(),
    ).rejects.toThrow('Discord unavailable')
    expect(await redis.get('wildbeast:epoch')).toBeNull()
    expect(await redis.get('wildbeast:epoch:pending')).toBeNull()
  })

  it('parks a different total as a pending next epoch', async () => {
    await new EpochCoordinator(redis, { ...NO_GRACE, totalShards: 8 }).resolve()

    const migrating = new EpochCoordinator(connect(), { totalShards: 16 })
    expect(await migrating.resolve()).toEqual({
      state: { epoch: 2, totalShards: 16 },
      role: 'pending',
    })
  })

  it('rejects a second, conflicting migration proposal', async () => {
    await new EpochCoordinator(redis, { ...NO_GRACE, totalShards: 8 }).resolve()
    await new EpochCoordinator(connect(), { totalShards: 16 }).resolve()

    const conflicting = new EpochCoordinator(connect(), { totalShards: 32 })
    await expect(conflicting.resolve()).rejects.toThrow(
      /Conflicting shard total migrations/,
    )
  })

  it('recovers from an abandoned conflicting proposal after its TTL', async () => {
    await new EpochCoordinator(redis, { ...NO_GRACE, totalShards: 8 }).resolve()
    await new EpochCoordinator(connect(), {
      totalShards: 16,
      pendingTtlMillis: 150,
    }).resolve()

    const corrected = new EpochCoordinator(connect(), {
      totalShards: 32,
      pendingTtlMillis: 150,
    })
    await expect(corrected.resolve()).rejects.toThrow(
      /Conflicting shard total migrations/,
    )
    await new Promise((resolveSleep) => setTimeout(resolveSleep, 200))
    await expect(corrected.resolve()).resolves.toMatchObject({
      state: { totalShards: 32 },
      role: 'pending',
    })
  })

  it('refuses promotion while the active epoch has live members', async () => {
    const epochs = new EpochCoordinator(redis, {
      ...NO_GRACE,
      totalShards: 8,
    })
    await epochs.resolve()
    const activeMembers = new ClusterCoordinator(redis, {
      clusterId: 'old-cluster',
      keyPrefix: epochKeyPrefix(1),
      membershipTtlMillis: MEMBERSHIP_TTL,
    })
    await activeMembers.heartbeat()

    const migrating = new EpochCoordinator(connect(), {
      totalShards: 16,
    })
    const { state: pending } = await migrating.resolve()

    expect(await migrating.tryPromote(pending)).toBe(false)

    // The old cluster withdraws (rolling deploy finished): promotion works
    // and is idempotent for other pending members.
    await activeMembers.withdraw()
    expect(await migrating.tryPromote(pending)).toBe(true)
    expect(await migrating.tryPromote(pending)).toBe(true)
    expect(await migrating.activeEpoch()).toEqual({
      epoch: 2,
      totalShards: 16,
    })
  })

  it('counts a silent old-epoch cluster until a lease TTL has passed', {
    timeout: 10_000,
  }, async () => {
    const epochs = new EpochCoordinator(redis, { ...NO_GRACE, totalShards: 8 })
    await epochs.resolve()
    const silent = new ClusterCoordinator(connect(), {
      clusterId: 'old-cluster',
      keyPrefix: epochKeyPrefix(1),
      membershipTtlMillis: 300,
      leaseTtlMillis: DRAIN_AFTER,
    })
    await silent.heartbeat()

    const migrating = new EpochCoordinator(connect(), {
      totalShards: 16,
      drainAfterMillis: DRAIN_AFTER,
    })
    const { state: pending } = await migrating.resolve()

    // Past the membership TTL it is no longer a live member, but it can
    // still be stopping shards: promotion has to keep waiting.
    await new Promise((resolveSleep) => setTimeout(resolveSleep, 600))
    expect(await silent.liveMembers()).toEqual([])
    expect(await migrating.tryPromote(pending)).toBe(false)

    await waitUntil(() => migrating.tryPromote(pending), {
      timeoutMillis: 3_000,
    })
  })

  it('never promotes over a missing active key and resumes once a serving cluster restores it', async () => {
    const { state } = await new EpochCoordinator(redis, {
      ...NO_GRACE,
      totalShards: 8,
    }).resolve()
    const serving = new ClusterCoordinator(connect(), {
      clusterId: 'old-cluster',
      keyPrefix: epochKeyPrefix(1),
      serving: { epochKey: 'wildbeast:epoch', state },
    })
    const migrating = new EpochCoordinator(connect(), {
      totalShards: 16,
      pendingTtlMillis: 300,
    })
    const { state: pending } = await migrating.resolve()

    // Polls outlast the proposal TTL with no old-epoch member alive.
    await redis.del('wildbeast:epoch')
    for (let poll = 0; poll < 4; poll++) {
      expect(await migrating.tryPromote(pending)).toBe(false)
      await new Promise((resolveSleep) => setTimeout(resolveSleep, 150))
    }
    expect(await migrating.activeEpoch()).toBeNull()
    expect(await redis.get('wildbeast:epoch:pending')).toBe(
      JSON.stringify(pending),
    )

    await serving.heartbeat()
    await serving.withdraw()
    expect(await migrating.tryPromote(pending)).toBe(true)
    expect(await migrating.activeEpoch()).toEqual(pending)
  })

  it('stops a serving cluster heartbeating once another epoch is active', async () => {
    const epochs = new EpochCoordinator(redis, { ...NO_GRACE, totalShards: 8 })
    const { state } = await epochs.resolve()
    const serving = new ClusterCoordinator(connect(), {
      clusterId: 'old-cluster',
      keyPrefix: epochKeyPrefix(1),
      serving: { epochKey: epochs.epochKey, state },
    })
    await serving.heartbeat()

    const migrating = new EpochCoordinator(connect(), { totalShards: 16 })
    const { state: pending } = await migrating.resolve()
    await serving.withdraw()
    expect(await migrating.tryPromote(pending)).toBe(true)

    // Coming back (after a fence, say) must not register it as alive again.
    await expect(serving.heartbeat()).rejects.toBeInstanceOf(
      EpochSupersededError,
    )
    expect(await serving.liveMembers()).toEqual([])
  })

  it('lets a serving fleet restore a lost epoch key before a joiner bootstraps', async () => {
    const epochs = new EpochCoordinator(redis, { ...NO_GRACE, totalShards: 8 })
    const { state } = await epochs.resolve()
    const serving = new ClusterCoordinator(connect(), {
      clusterId: 'old-cluster',
      keyPrefix: epochKeyPrefix(1),
      serving: { epochKey: epochs.epochKey, state },
    })
    await serving.heartbeat()

    // Redis loses everything while the fleet keeps serving.
    await redis.flushall()
    const joiner = new EpochCoordinator(connect(), {
      totalShards: 16,
      bootstrapGraceMillis: 500,
    })
    const recommendedShards = vi.fn(async () => 32)
    const autoJoiner = new EpochCoordinator(connect(), {
      totalShards: 'auto',
      recommendedShards,
      bootstrapGraceMillis: 500,
    })
    const joining = joiner.resolve()
    const autoJoining = autoJoiner.resolve()
    await new Promise((resolveSleep) => setTimeout(resolveSleep, 100))
    await serving.heartbeat()

    // The other total parks behind the restored epoch instead of joining it.
    expect(await autoJoining).toEqual({ role: 'active', state })
    expect(await joining).toEqual({
      role: 'pending',
      state: { epoch: 2, totalShards: 16 },
    })
    expect(await epochs.activeEpoch()).toEqual(state)
  })

  it('migrates a serving fleet to a new shard total without overlap', {
    timeout: 20_000,
  }, async () => {
    // Old fleet: one cluster with 8 shards, serving.
    const oldCoordinator = new ClusterCoordinator(connect(), {
      clusterId: 'old-cluster',
      keyPrefix: epochKeyPrefix(1),
      membershipTtlMillis: MEMBERSHIP_TTL,
    })
    const oldEpochs = new EpochCoordinator(connect(), {
      ...NO_GRACE,
      totalShards: 8,
    })
    expect((await oldEpochs.resolve()).role).toBe('active')

    const oldHost = new FakeHost()
    const oldReconciler = new ShardReconciler(
      oldCoordinator,
      oldHost,
      {
        clusterId: 'old-cluster',
        totalShards: 8,
        tickMillis: 100,
        settleMillis: 250,
      },
      silentLogger,
    )
    await oldReconciler.start()
    await waitUntil(() => oldHost.shards.size === 8)

    // New fleet arrives with 16 shards: parks as pending epoch 2.
    const newEpochs = new EpochCoordinator(connect(), {
      totalShards: 16,
    })
    const resolution = await newEpochs.resolve()
    expect(resolution.role).toBe('pending')

    const newCoordinator = new ClusterCoordinator(connect(), {
      clusterId: 'new-cluster',
      keyPrefix: epochKeyPrefix(2),
      membershipTtlMillis: MEMBERSHIP_TTL,
    })
    const parked = awaitEpochActivation({
      epochs: newEpochs,
      pending: resolution.state,
      heartbeat: () => newCoordinator.heartbeat(),
      pollMillis: 100,
    })

    // While the old fleet serves, the new one must stay parked.
    await new Promise((resolveSleep) => setTimeout(resolveSleep, 500))
    expect(await newEpochs.activeEpoch()).toEqual({
      epoch: 1,
      totalShards: 8,
    })

    // The old fleet drains (rolling deploy replaces it).
    await oldReconciler.shutdown()
    expect(oldHost.shards.size).toBe(0)

    // Promotion happens, and the new fleet takes over all 16 shards.
    expect(await parked).toBe(true)
    const newHost = new FakeHost()
    const newReconciler = new ShardReconciler(
      newCoordinator,
      newHost,
      {
        clusterId: 'new-cluster',
        totalShards: 16,
        tickMillis: 100,
        settleMillis: 250,
      },
      silentLogger,
    )
    await newReconciler.start()
    await waitUntil(() => newHost.shards.size === 16)

    await newReconciler.shutdown()
  })

  it('stops waiting when aborted', async () => {
    await new EpochCoordinator(redis, { ...NO_GRACE, totalShards: 8 }).resolve()
    // Keep the active epoch occupied so the waiter can't promote instantly.
    const activeMembers = new ClusterCoordinator(redis, {
      clusterId: 'old-cluster',
      keyPrefix: epochKeyPrefix(1),
    })
    await activeMembers.heartbeat()

    const migrating = new EpochCoordinator(connect(), { totalShards: 16 })
    const { state: pending } = await migrating.resolve()

    const abort = new AbortController()
    const waiting = awaitEpochActivation({
      epochs: migrating,
      pending,
      heartbeat: async () => undefined,
      pollMillis: 50,
      signal: abort.signal,
    })
    abort.abort()
    expect(await waiting).toBe(false)
  })
})
