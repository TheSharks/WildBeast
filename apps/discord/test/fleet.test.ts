import { silentLogger } from '@thesharks/test-utils'
import { describe, expect, it, vi } from 'vitest'
import {
  FleetManager,
  type FleetOptions,
  SHUTDOWN_MESSAGE,
  type ShardingHost,
} from '../src/fleet/manager.mjs'
import type { EpochState } from '../src/sharding/epochs.mjs'

function fakeHost(ids: number[]) {
  const alive = new Map<number, { deaths: Array<() => void> }>()
  const events: string[] = []
  const ready = new Set<number>()
  const host: ShardingHost & {
    die(id: number): void
    events: string[]
    ready: Set<number>
  } = {
    events,
    ready,
    shardIds: () => [...alive.keys()],
    isAlive: (id) => alive.has(id),
    isReady: (id) => ready.has(id),
    start: async (id) => {
      alive.set(id, { deaths: [] })
      events.push(`start:${id}`)
    },
    resolveShardList: async () => ids,
    send: async (id, message) => {
      events.push(
        `send:${id}:${(message as { _wildbeast: string })._wildbeast}`,
      )
    },
    awaitDeath: (id) =>
      new Promise<void>((resolve) => {
        const shard = alive.get(id)
        if (!shard) return resolve()
        shard.deaths.push(resolve)
      }),
    kill: (id) => {
      events.push(`kill:${id}`)
      host.die(id)
    },
    forget: (id) => {
      events.push(`forget:${id}`)
      alive.delete(id)
      ready.delete(id)
    },
    setRespawn: (enabled) => {
      events.push(`respawn:${enabled}`)
    },
    die: (id) => {
      const shard = alive.get(id)
      alive.delete(id)
      ready.delete(id)
      for (const resolve of shard?.deaths ?? []) resolve()
    },
  }
  return host
}

describe('replacement fleet manager', () => {
  it('spawns a static shard list and stops every worker with the shutdown message', async () => {
    const host = fakeHost([0, 1])
    const fleet = new FleetManager({
      clusterId: 'c1',
      clustering: { mode: 'static', totalShards: 2, shardList: [0, 1] },
      host,
      logger: silentLogger,
      stopGraceMillis: 50,
      spawnDelayMillis: 0,
    })
    await fleet.start()
    expect(fleet.phase).toBe('serving')
    const stop = fleet.stop()
    expect(fleet.stop()).toBe(stop)
    await vi.waitFor(() =>
      expect(host.events).toContain(`send:1:${SHUTDOWN_MESSAGE._wildbeast}`),
    )
    expect(fleet.isIntentionalStop(0)).toBe(true)
    host.die(0)
    // Shard 1 hangs; it is terminated after the grace period.
    await stop
    expect(host.events).toContain('kill:1')
    expect(fleet.phase).toBe('stopped')
    expect(host.isAlive(1)).toBe(false)
  })

  it('is ready in static mode only while every spawned shard is ready', async () => {
    const host = fakeHost([0, 1])
    const fleet = new FleetManager({
      clusterId: 'c1',
      clustering: { mode: 'static', totalShards: 2, shardList: [0, 1] },
      host,
      logger: silentLogger,
      stopGraceMillis: 50,
      spawnDelayMillis: 0,
    })
    expect(fleet.health()).toEqual({
      ready: false,
      phase: 'new',
      shards: { expected: null, ready: 0 },
    })
    await fleet.start()
    host.ready.add(0)
    expect(fleet.health()).toEqual({
      ready: false,
      phase: 'serving',
      shards: { expected: 2, ready: 1 },
    })
    host.ready.add(1)
    expect(fleet.health().ready).toBe(true)
    // A gateway reconnect clears a live shard's ready flag.
    host.ready.delete(1)
    expect(fleet.health().ready).toBe(false)
    host.ready.add(1)
    const stop = fleet.stop()
    expect(fleet.health()).toMatchObject({ ready: false, phase: 'stopping' })
    host.die(0)
    host.die(1)
    await stop
  })

  it('stops a static startup between spawns without starting the remaining shards', async () => {
    const host = fakeHost([0, 1, 2])
    const fleet = new FleetManager({
      clusterId: 'c1',
      clustering: { mode: 'static', totalShards: 3, shardList: [0, 1, 2] },
      host,
      logger: silentLogger,
      stopGraceMillis: 50,
      // A stop that sat out this delay would outlast the test.
      spawnDelayMillis: 60_000,
    })
    const start = fleet.start()
    await vi.waitFor(() => expect(host.isAlive(0)).toBe(true))
    const stop = fleet.stop()
    await start
    host.die(0)
    await stop
    expect(host.events.filter((event) => event.startsWith('start:'))).toEqual([
      'start:0',
    ])
    expect(fleet.phase).toBe('stopped')
  })

  function autonomous(
    role: 'active' | 'pending',
    host: ShardingHost,
    overrides: Partial<FleetOptions> = {},
  ) {
    const state: EpochState = { epoch: 3, totalShards: 4 } as EpochState
    const membership = {
      heartbeat: vi.fn(async () => undefined),
      withdraw: vi.fn(async () => undefined),
    }
    let promoted = false
    const epochs = {
      resolve: vi.fn(async () => ({ role, state })),
      tryPromote: vi.fn(async () => promoted),
      activeKeyMissing: false,
      epochKey: 'wildbeast:epoch',
    }
    const reconciler = {
      start: vi.fn(async () => undefined),
      shutdown: vi.fn(async () => undefined),
      assigned: vi.fn((): number[] | undefined => undefined),
    }
    const seen: number[] = []
    const fleet = new FleetManager({
      clusterId: 'c1',
      clustering: { mode: 'autonomous', totalShards: 4 },
      host,
      logger: silentLogger,
      stopGraceMillis: 50,
      onEpoch: (resolved) => seen.push(resolved.epoch),
      coordination: {
        epochs,
        membership: () => membership as never,
        reconciler: () => reconciler,
      },
      ...overrides,
    })
    return {
      fleet,
      epochs,
      membership,
      reconciler,
      seen,
      promote: () => {
        promoted = true
      },
    }
  }

  it('starts the reconciler in the active epoch and shuts it down first', async () => {
    const host = fakeHost([])
    const { fleet, reconciler, seen } = autonomous('active', host)
    await fleet.start()
    expect(fleet.phase).toBe('serving')
    expect(seen).toEqual([3])
    expect(host.events).toContain('respawn:false')
    expect(reconciler.start).toHaveBeenCalledOnce()
    await fleet.stop()
    expect(reconciler.shutdown).toHaveBeenCalledOnce()
    expect(fleet.phase).toBe('stopped')
  })

  it('is ready in autonomous mode once every assigned shard is ready', async () => {
    const host = fakeHost([])
    const { fleet, reconciler } = autonomous('active', host)
    await fleet.start()
    expect(fleet.health()).toEqual({
      ready: false,
      phase: 'serving',
      shards: { expected: null, ready: 0 },
    })
    // More clusters than shards: nothing to run is still ready.
    reconciler.assigned.mockReturnValue([])
    expect(fleet.health().ready).toBe(true)
    reconciler.assigned.mockReturnValue([1, 3])
    host.ready.add(1)
    expect(fleet.health()).toEqual({
      ready: false,
      phase: 'serving',
      shards: { expected: 2, ready: 1 },
    })
    host.ready.add(3)
    expect(fleet.health().ready).toBe(true)
    await fleet.stop()
  })

  it('is ready while parked, so a rolling deploy can drain the old fleet', async () => {
    const host = fakeHost([])
    const { fleet } = autonomous('pending', host)
    const start = fleet.start()
    await vi.waitFor(() => expect(fleet.phase).toBe('parked'))
    expect(fleet.health()).toEqual({
      ready: true,
      phase: 'parked',
      shards: { expected: 0, ready: 0 },
    })
    await fleet.stop()
    await start
  })

  it('parks a pending cluster, keeps heartbeating, and withdraws if stopped before activation', async () => {
    const host = fakeHost([])
    const { fleet, membership, reconciler } = autonomous('pending', host)
    const start = fleet.start()
    await vi.waitFor(() => expect(fleet.phase).toBe('parked'))
    await vi.waitFor(() => expect(membership.heartbeat).toHaveBeenCalled())
    await fleet.stop()
    await start
    expect(membership.withdraw).toHaveBeenCalledOnce()
    expect(reconciler.start).not.toHaveBeenCalled()
    expect(fleet.phase).toBe('stopped')
  })

  async function withShardHost(host: ReturnType<typeof fakeHost>) {
    let shardHost!: Parameters<
      NonNullable<NonNullable<FleetOptions['coordination']>['reconciler']>
    >[1]
    const { fleet } = autonomous('active', host, {
      coordination: {
        epochs: {
          resolve: async () => ({
            role: 'active',
            state: { epoch: 1, totalShards: 2 } as EpochState,
          }),
          tryPromote: async () => false,
          activeKeyMissing: false,
          epochKey: 'wildbeast:epoch',
        },
        membership: () =>
          ({
            heartbeat: async () => undefined,
            withdraw: async () => undefined,
          }) as never,
        reconciler: (_coordinator, given) => {
          shardHost = given
          return {
            start: async () => undefined,
            shutdown: async () => undefined,
            assigned: () => undefined,
          }
        },
      },
    })
    await fleet.start()
    return { fleet, shardHost }
  }

  it('stops and forgets a shard when the reconciler moves it', async () => {
    const host = fakeHost([])
    const { fleet, shardHost } = await withShardHost(host)
    await shardHost.start(1)
    expect(host.isAlive(1)).toBe(true)
    const stop = shardHost.stop(1)
    await vi.waitFor(() =>
      expect(host.events).toContain(`send:1:${SHUTDOWN_MESSAGE._wildbeast}`),
    )
    expect(fleet.isIntentionalStop(1)).toBe(true)
    host.die(1)
    await stop
    expect(host.events).toContain('forget:1')
    expect(fleet.isIntentionalStop(1)).toBe(false)
    await fleet.stop()
  })

  it('kills a lease-lost shard at once, as an intentional stop', async () => {
    const host = fakeHost([])
    const { fleet, shardHost } = await withShardHost(host)
    await shardHost.start(1)
    const kill = host.kill
    let intentional: boolean | undefined
    host.kill = (id) => {
      intentional = fleet.isIntentionalStop(id)
      kill(id)
    }

    await shardHost.terminate(1)
    expect(host.events).toContain('kill:1')
    expect(host.events).not.toContain(`send:1:${SHUTDOWN_MESSAGE._wildbeast}`)
    expect(host.events).toContain('forget:1')
    expect(intentional).toBe(true)
    expect(fleet.isIntentionalStop(1)).toBe(false)
    await fleet.stop()
  })

  it('stops cleanly while it waits to bootstrap the first epoch', async () => {
    const host = fakeHost([])
    const { fleet, epochs, reconciler } = autonomous('active', host)
    epochs.resolve.mockImplementation(
      ((signal: AbortSignal) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason))
        })) as never,
    )
    const start = fleet.start()
    await vi.waitFor(() => expect(epochs.resolve).toHaveBeenCalled())
    await fleet.stop()
    await expect(start).resolves.toBeUndefined()
    expect(reconciler.start).not.toHaveBeenCalled()
    expect(fleet.phase).toBe('stopped')
  })
})
