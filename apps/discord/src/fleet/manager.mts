import { setTimeout as sleep } from 'node:timers/promises'
import type { ILogger } from '@sapphire/framework'
import { Redis } from 'ioredis'
import type { ClusteringConfig } from '../sharding/config.mjs'
import { ClusterCoordinator } from '../sharding/coordination.mjs'
import {
  awaitEpochActivation,
  EpochCoordinator,
  type EpochState,
  epochKeyPrefix,
} from '../sharding/epochs.mjs'
import {
  COORDINATION_COMMAND_TIMEOUT_MILLIS,
  SHARD_STOP_GRACE_MILLIS,
} from '../sharding/lifecycle.mjs'
import { type ShardHost, ShardReconciler } from '../sharding/reconciler.mjs'
import type { RedisConnectionOptions } from '../utils/redis.mjs'

/** Lifecycle of shard workers, as the manager sees it. */
export interface ShardingHost {
  shardIds(): number[]
  isAlive(shardId: number): boolean
  /** Whether the shard's gateway session is ready to receive events. */
  isReady(shardId: number): boolean
  /** Create the shard if needed and spawn it; resolves once spawned. */
  start(shardId: number): Promise<void>
  /** Static mode: the configured shard list, with `auto` resolved. */
  resolveShardList(): Promise<number[]>
  send(shardId: number, message: unknown): Promise<void>
  awaitDeath(shardId: number): Promise<void>
  kill(shardId: number): void
  /** Drop a stopped shard so a later start recreates it. */
  forget(shardId: number): void
  setRespawn(enabled: boolean): void
}

export interface Membership {
  heartbeat(): Promise<void>
  withdraw(): Promise<void>
}

export interface Reconciler {
  start(): Promise<void>
  shutdown(): Promise<void>
  /** The shards this cluster should run, or undefined while that is unknown. */
  assigned(): number[] | undefined
}

export interface FleetOptions {
  clusterId: string
  clustering: ClusteringConfig
  host: ShardingHost
  logger: ILogger
  redis?: RedisConnectionOptions
  recommendedShards?: () => Promise<number>
  stopGraceMillis?: number
  spawnDelayMillis?: number
  /** Called before shards spawn so workers inherit the resolved epoch. */
  onEpoch?: (state: EpochState) => void
  /** Test seams; production builds Redis-backed coordination. */
  coordination?: {
    epochs: Pick<
      EpochCoordinator,
      'resolve' | 'tryPromote' | 'activeKeyMissing' | 'epochKey'
    >
    /** A parked cluster heartbeats into an epoch that is not active yet. */
    membership(
      state: EpochState,
      role: 'parked' | 'serving',
    ): Membership & ShardReconcilerCoordinator
    reconciler?: (
      coordinator: ShardReconcilerCoordinator,
      host: ShardHost,
      state: EpochState,
    ) => Reconciler
  }
}

type ShardReconcilerCoordinator = ConstructorParameters<
  typeof ShardReconciler
>[0]

export const SHUTDOWN_MESSAGE = { _wildbeast: 'shutdown' }

// The spacing discord.js leaves between shard spawns.
const SHARD_SPAWN_DELAY_MILLIS = 5_500

export type FleetPhase =
  'new' | 'starting' | 'parked' | 'serving' | 'stopping' | 'stopped'

export interface FleetHealth {
  ready: boolean
  phase: FleetPhase
  /** `expected` is null while the cluster does not know which shards it runs. */
  shards: { expected: number | null; ready: number }
}

/**
 * Owns shard workers for one cluster. Static mode spawns a fixed list;
 * autonomous mode joins the fleet epoch and lets the reconciler own shards
 * through Redis leases. Stopping is idempotent and never leaves a worker
 * alive past the grace period.
 */
export class FleetManager {
  private currentPhase: FleetPhase = 'new'
  private readonly intentionalStops = new Set<number>()
  private readonly abort = new AbortController()
  private readonly stopGraceMillis: number
  private readonly spawnDelayMillis: number
  private redis?: Redis
  private parked?: Membership
  private reconciler?: Reconciler
  private stopping?: Promise<void>
  private startup?: Promise<void>

  public constructor(private readonly options: FleetOptions) {
    this.stopGraceMillis = options.stopGraceMillis ?? SHARD_STOP_GRACE_MILLIS
    this.spawnDelayMillis = options.spawnDelayMillis ?? SHARD_SPAWN_DELAY_MILLIS
  }

  public get phase(): FleetPhase {
    return this.currentPhase
  }

  /**
   * Readiness for supervisors. A parked cluster is ready: it runs no shards
   * by design, and a rolling deploy that waited on it would never drain the
   * old fleet.
   */
  public health(): FleetHealth {
    const { host } = this.options
    const phase = this.currentPhase
    const expected =
      phase === 'parked'
        ? []
        : phase !== 'serving'
          ? undefined
          : this.reconciler
            ? this.reconciler.assigned()
            : host.shardIds()
    const ready = expected?.filter((shardId) => host.isReady(shardId)) ?? []
    return {
      ready: expected !== undefined && ready.length === expected.length,
      phase,
      shards: { expected: expected?.length ?? null, ready: ready.length },
    }
  }

  public start(): Promise<void> {
    this.currentPhase = 'starting'
    this.startup = this.run()
    return this.startup
  }

  private async run(): Promise<void> {
    const { clustering, host, logger } = this.options
    if (clustering.mode === 'static') {
      const { signal } = this.abort
      // Not `ShardingManager.spawn`: its loop cannot be stopped, so a stop
      // during boot would wait while every remaining shard spawned.
      const shardIds = await host.resolveShardList()
      for (const [index, shardId] of shardIds.entries()) {
        if (index > 0) {
          await sleep(this.spawnDelayMillis, undefined, { signal }).catch(
            () => undefined,
          )
        }
        if (signal.aborted) return
        await host.start(shardId)
      }
      if (signal.aborted) return
      this.currentPhase = 'serving'
      logger.info(`Spawned ${shardIds.length} shard(s)`)
      return
    }
    // The reconciler is the only respawn authority in autonomous mode.
    host.setRespawn(false)
    const coordination = this.options.coordination ?? this.redisCoordination()
    let resolution: Awaited<ReturnType<EpochCoordinator['resolve']>>
    try {
      resolution = await coordination.epochs.resolve(this.abort.signal)
    } catch (error) {
      // Stopped while waiting to bootstrap the first epoch.
      if (this.abort.signal.aborted) return
      throw error
    }
    const epoch = resolution.state
    if (resolution.role === 'pending') {
      logger.warn(
        `Joining epoch ${epoch.epoch} (${epoch.totalShards} shards); parked until the old fleet drains`,
      )
      this.currentPhase = 'parked'
      const parked = coordination.membership(epoch, 'parked')
      this.parked = parked
      const activated = await awaitEpochActivation({
        epochs: coordination.epochs as EpochCoordinator,
        pending: epoch,
        heartbeat: () => parked.heartbeat(),
        signal: this.abort.signal,
        logger,
      })
      if (!activated) {
        await parked.withdraw().catch(() => undefined)
        this.parked = undefined
        return
      }
      // Promotion keeps the same membership; the reconciler continues it.
      this.parked = undefined
      logger.info(
        `Epoch ${epoch.epoch} activated (${epoch.totalShards} shards)`,
      )
    }
    if (this.abort.signal.aborted) return
    this.options.onEpoch?.(epoch)
    const coordinator = coordination.membership(epoch, 'serving')
    const shardHost: ShardHost = {
      currentShards: () => host.shardIds(),
      isAlive: (shardId) => host.isAlive(shardId),
      start: (shardId) => host.start(shardId),
      stop: async (shardId) => {
        // The next owner starts a new gateway session; see the gateway
        // resource in runtime/composition.
        await this.stopShard(shardId)
        host.forget(shardId)
      },
      terminate: async (shardId) => {
        await this.terminateShard(shardId)
        host.forget(shardId)
      },
    }
    const reconciler =
      coordination.reconciler?.(coordinator, shardHost, epoch) ??
      new ShardReconciler(
        coordinator,
        shardHost,
        { clusterId: this.options.clusterId, totalShards: epoch.totalShards },
        logger,
      )
    this.reconciler = reconciler
    await reconciler.start()
    this.currentPhase = 'serving'
    logger.info(
      `Reconciler started in epoch ${epoch.epoch}; shard ownership follows fleet membership`,
    )
  }

  private redisCoordination(): NonNullable<FleetOptions['coordination']> {
    if (!this.options.redis)
      throw new Error('Autonomous clustering requires Redis')
    const redis = new Redis({
      ...this.options.redis,
      commandTimeout: COORDINATION_COMMAND_TIMEOUT_MILLIS,
    })
    this.redis = redis
    const { totalShards } = this.options.clustering
    const epochs = new EpochCoordinator(redis, {
      totalShards,
      recommendedShards: this.options.recommendedShards,
    })
    return {
      epochs,
      membership: (state, role) =>
        new ClusterCoordinator(redis, {
          clusterId: this.options.clusterId,
          keyPrefix: epochKeyPrefix(state.epoch),
          ...(role === 'serving'
            ? { serving: { epochKey: epochs.epochKey, state } }
            : {}),
        }),
    }
  }

  /** Ask a worker to leave and make sure it does. */
  public async stopShard(shardId: number): Promise<void> {
    const { host, logger } = this.options
    if (!host.isAlive(shardId)) return
    this.intentionalStops.add(shardId)
    try {
      const death = host.awaitDeath(shardId)
      // Signals only reach the main thread; worker-mode shards rely on this
      // message to flush before exiting.
      await host.send(shardId, SHUTDOWN_MESSAGE).catch(() => undefined)
      if (!(await withinGrace(death, this.stopGraceMillis))) {
        logger.warn(`Shard ${shardId} did not exit in time; terminating it`)
        try {
          host.kill(shardId)
        } catch {
          // already dead
        }
      }
    } finally {
      this.intentionalStops.delete(shardId)
    }
  }

  /** Kill a worker at once, without the shutdown message or grace. */
  public async terminateShard(shardId: number): Promise<void> {
    const { host } = this.options
    if (!host.isAlive(shardId)) return
    this.intentionalStops.add(shardId)
    try {
      const death = host.awaitDeath(shardId)
      host.kill(shardId)
      await death
    } finally {
      this.intentionalStops.delete(shardId)
    }
  }

  public isIntentionalStop(shardId: number): boolean {
    return (
      this.currentPhase === 'stopping' || this.intentionalStops.has(shardId)
    )
  }

  public stop(): Promise<void> {
    if (this.stopping) return this.stopping
    this.currentPhase = 'stopping'
    this.stopping = this.finish()
    return this.stopping
  }

  private async finish(): Promise<void> {
    const { host, logger } = this.options
    host.setRespawn(false)
    this.abort.abort()
    await this.startup?.catch(() => undefined)
    logger.info('Shutting down: asking shards to exit')
    try {
      await this.parked?.withdraw()
    } catch {
      // Membership expires on its own.
    }
    if (this.reconciler) {
      // Stops owned shards, releases leases and withdraws from the fleet.
      await this.reconciler.shutdown()
    } else {
      await Promise.all(
        host.shardIds().map((shardId) => this.stopShard(shardId)),
      )
    }
    try {
      this.redis?.disconnect()
    } catch {
      // nothing to do
    }
    this.currentPhase = 'stopped'
  }
}

async function withinGrace(
  promise: Promise<unknown>,
  timeoutMillis: number,
): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([
      promise.then(() => true),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMillis)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
