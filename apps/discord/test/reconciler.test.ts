import { silentLogger, waitUntil } from '@thesharks/test-utils'
import { describe, expect, it } from 'vitest'
import {
  type ReconcilerCoordinator,
  type ShardHost,
  ShardReconciler,
} from '../src/sharding/reconciler.mjs'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise
  })
  return { promise, resolve }
}

class FakeCoordinator implements ReconcilerCoordinator {
  public heartbeats = 0
  public renewals = 0
  public withdrawals = 0
  public forceLeaseLoss = false
  /** Heartbeats left to fail; Infinity simulates a sustained Redis outage. */
  public failHeartbeats = 0
  /** While set, heartbeats wait on it: a call that neither returns nor fails. */
  public heartbeatGate?: Promise<void>
  /** The next heartbeat takes this long to fail, like a call timing out. */
  public slowFailureMillis?: number
  public readonly leases = new Set<number>()
  public readonly releases: number[] = []

  public async heartbeat(): Promise<void> {
    await this.heartbeatGate
    if (this.slowFailureMillis !== undefined) {
      const millis = this.slowFailureMillis
      this.slowFailureMillis = undefined
      await new Promise((resolve) => setTimeout(resolve, millis))
      throw new Error('coordination timed out')
    }
    if (this.failHeartbeats > 0) {
      this.failHeartbeats -= 1
      throw new Error('coordination unreachable')
    }
    this.heartbeats += 1
  }

  public async liveMembers(): Promise<string[]> {
    return ['cluster-a']
  }

  public async withdraw(): Promise<void> {
    this.withdrawals += 1
  }

  public async acquireLease(shardId: number): Promise<boolean> {
    if (this.forceLeaseLoss) return false
    this.leases.add(shardId)
    return true
  }

  public async renewLease(shardId: number): Promise<boolean> {
    this.renewals += 1
    return !this.forceLeaseLoss && this.leases.has(shardId)
  }

  public async releaseLease(shardId: number): Promise<void> {
    this.releases.push(shardId)
    this.leases.delete(shardId)
  }
}

/**
 * Models real Redis SET NX: acquiring fails when the key already exists,
 * even when it holds our own id. A fence that clears local state without
 * DEL deadlocks against this unless the recovery path renews first.
 */
class StrictNxCoordinator extends FakeCoordinator {
  public override async acquireLease(shardId: number): Promise<boolean> {
    if (this.forceLeaseLoss) return false
    if (this.leases.has(shardId)) return false
    this.leases.add(shardId)
    return true
  }
}

class ControlledHost implements ShardHost {
  public readonly shards = new Set<number>()
  public readonly starts: number[] = []
  public readonly stops: number[] = []
  public readonly terminations: number[] = []
  public startGate?: Promise<void>
  public readonly startGates = new Map<number, Promise<void>>()
  public stopGate?: Promise<void>
  public addBeforeStartResolves = false

  public currentShards(): number[] {
    return [...this.shards]
  }

  public isAlive(shardId: number): boolean {
    return this.shards.has(shardId)
  }

  public async start(shardId: number): Promise<void> {
    this.starts.push(shardId)
    if (this.addBeforeStartResolves) this.shards.add(shardId)
    await (this.startGates.get(shardId) ?? this.startGate)
    this.shards.add(shardId)
  }

  public async stop(shardId: number): Promise<void> {
    this.stops.push(shardId)
    await this.stopGate
    this.shards.delete(shardId)
  }

  public async terminate(shardId: number): Promise<void> {
    this.terminations.push(shardId)
    this.shards.delete(shardId)
  }
}

function reconciler(
  coordinator: FakeCoordinator,
  host: ControlledHost,
  totalShards = 1,
) {
  return new ShardReconciler(
    coordinator,
    host,
    {
      clusterId: 'cluster-a',
      totalShards,
      tickMillis: 10,
      settleMillis: 0,
      fenceAfterMillis: 100,
    },
    silentLogger,
  )
}

describe('ShardReconciler liveness', () => {
  it('keeps heartbeating and renewing while a shard start is blocked', async () => {
    const coordinator = new FakeCoordinator()
    const host = new ControlledHost()
    const start = deferred()
    host.startGate = start.promise
    const subject = reconciler(coordinator, host)
    await subject.start()

    await waitUntil(() => host.starts.length === 1)
    await waitUntil(
      () => coordinator.heartbeats >= 5 && coordinator.renewals >= 2,
    )

    // The lifecycle worker is still waiting, proving liveness did not wait
    // for host.start() before renewing the lease acquired for that shard.
    expect(host.shards.size).toBe(0)
    start.resolve()
    await waitUntil(() => host.shards.has(0))
    await subject.shutdown()
  })

  it('terminates a shard without draining when renewal proves its lease was lost', async () => {
    const coordinator = new FakeCoordinator()
    const host = new ControlledHost()
    const start = deferred()
    host.startGate = start.promise
    host.addBeforeStartResolves = true
    // A graceful stop would hang here; the new holder may already be starting the shard.
    host.stopGate = new Promise(() => undefined)
    const subject = reconciler(coordinator, host)
    await subject.start()

    await waitUntil(() => host.starts.length === 1)
    coordinator.forceLeaseLoss = true
    coordinator.leases.clear()

    // Terminated even though the lifecycle worker is still blocked in start().
    await waitUntil(() => !host.shards.has(0))
    expect(host.terminations).toEqual([0])
    expect(host.stops).toEqual([])
    host.stopGate = undefined
    start.resolve()
    await subject.shutdown()
  })

  it('terminates a running shard whose lease another process holds', async () => {
    const coordinator = new FakeCoordinator()
    coordinator.forceLeaseLoss = true
    const host = new ControlledHost()
    host.stopGate = new Promise(() => undefined)
    const subject = reconciler(coordinator, host)
    await subject.start()

    // Assigned shard 0 but waiting for its lease, a copy of it turns up running.
    await waitUntil(() => coordinator.heartbeats >= 3)
    host.shards.add(0)
    await waitUntil(() => !host.shards.has(0))
    expect(host.terminations).toEqual([0])
    expect(host.stops).toEqual([])
    host.stopGate = undefined
    await subject.shutdown()
  })

  it('tolerates a coordination blip shorter than the fencing deadline', async () => {
    const coordinator = new FakeCoordinator()
    const host = new ControlledHost()
    const subject = reconciler(coordinator, host)
    await subject.start()
    await waitUntil(() => host.shards.has(0))

    // One failed round at a 10ms tick is well inside the 100ms deadline.
    const heartbeatsBefore = coordinator.heartbeats
    coordinator.failHeartbeats = 1
    await waitUntil(() => coordinator.heartbeats >= heartbeatsBefore + 3)

    expect(host.stops).toEqual([])
    expect(host.shards.has(0)).toBe(true)
    await subject.shutdown()
  })

  it('reports its assignment only once membership settled and while it owns shards', async () => {
    const coordinator = new FakeCoordinator()
    const host = new ControlledHost()
    const subject = reconciler(coordinator, host)
    await subject.start()
    // The first round only records the membership it saw.
    expect(subject.assigned()).toBeUndefined()
    await waitUntil(() => subject.assigned() !== undefined)
    expect(subject.assigned()).toEqual([0])

    coordinator.failHeartbeats = Number.POSITIVE_INFINITY
    await waitUntil(() => !host.shards.has(0))
    expect(subject.assigned()).toBeUndefined()
    coordinator.failHeartbeats = 0
    await waitUntil(() => subject.assigned() !== undefined)
    expect(subject.assigned()).toEqual([0])

    await subject.shutdown()
    expect(subject.assigned()).toBeUndefined()
  })

  it('fences once coordination stays unreachable past the deadline', async () => {
    const coordinator = new FakeCoordinator()
    const host = new ControlledHost()
    const subject = reconciler(coordinator, host)
    await subject.start()
    await waitUntil(() => host.shards.has(0))

    coordinator.failHeartbeats = Number.POSITIVE_INFINITY
    await waitUntil(() => !host.shards.has(0))

    // Recovery resumes ownership.
    coordinator.failHeartbeats = 0
    await waitUntil(() => host.shards.has(0))
    await subject.shutdown()
  })

  it('fences at the deadline while a coordination call hangs', async () => {
    const coordinator = new FakeCoordinator()
    const host = new ControlledHost()
    const subject = reconciler(coordinator, host)
    await subject.start()
    await waitUntil(() => host.shards.has(0))

    // A silent partition: the call never settles, so no tick ever fails.
    const partition = deferred()
    coordinator.heartbeatGate = partition.promise
    await waitUntil(() => !host.shards.has(0))
    expect(coordinator.leases.has(0)).toBe(true)

    // The stalled call lands once the partition heals; ownership resumes.
    coordinator.heartbeatGate = undefined
    partition.resolve()
    await waitUntil(() => host.shards.has(0))
    await subject.shutdown()
  })

  it('lets fence stops finish before resuming after a stalled call lands', async () => {
    const coordinator = new FakeCoordinator()
    const host = new ControlledHost()
    const subject = reconciler(coordinator, host)
    await subject.start()
    await waitUntil(() => host.shards.has(0))

    const partition = deferred()
    const stop = deferred()
    coordinator.heartbeatGate = partition.promise
    host.stopGate = stop.promise
    await waitUntil(() => host.stops.includes(0))

    // Coordination is back while the fenced shard is still draining.
    coordinator.heartbeatGate = undefined
    partition.resolve()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(host.starts).toEqual([0])

    host.stopGate = undefined
    stop.resolve()
    await waitUntil(() => host.starts.length === 2 && host.shards.has(0))
    await subject.shutdown()
  })

  it('retries a round that was slow to fail before the fencing deadline', async () => {
    const coordinator = new FakeCoordinator()
    const host = new ControlledHost()
    const subject = new ShardReconciler(
      coordinator,
      host,
      {
        clusterId: 'cluster-a',
        totalShards: 1,
        tickMillis: 200,
        retryMillis: 20,
        settleMillis: 0,
        fenceAfterMillis: 400,
      },
      silentLogger,
    )
    await subject.start()
    await waitUntil(() => host.shards.has(0))

    // The round fails 300ms after the last success; another full tick would
    // put the retry past the 400ms deadline.
    coordinator.slowFailureMillis = 100
    await waitUntil(() => coordinator.slowFailureMillis === undefined)
    await new Promise((resolve) => setTimeout(resolve, 500))

    expect(host.stops).toEqual([])
    expect(host.shards.has(0)).toBe(true)
    await subject.shutdown()
  })

  it('waits for an in-flight spawn before releasing its lease on shutdown', async () => {
    const coordinator = new FakeCoordinator()
    const host = new ControlledHost()
    const start = deferred()
    host.startGate = start.promise
    const subject = reconciler(coordinator, host)
    await subject.start()
    await waitUntil(() => host.starts.length === 1)

    let finished = false
    const shuttingDown = subject.shutdown().then(() => {
      finished = true
    })
    await new Promise((resolve) => setTimeout(resolve, 50))

    // The spawn is still pending, so its lease must still be held.
    expect(finished).toBe(false)
    expect(coordinator.releases).toEqual([])

    start.resolve()
    await shuttingDown
    expect(host.stops).toContain(0)
    expect(host.shards.has(0)).toBe(false)
    expect(coordinator.releases).toContain(0)
  })

  it('stops all owned shards concurrently during graceful shutdown', async () => {
    const coordinator = new FakeCoordinator()
    const host = new ControlledHost()
    const subject = reconciler(coordinator, host, 3)
    await subject.start()
    await waitUntil(() => host.shards.size === 3)

    const stops = deferred()
    host.stopGate = stops.promise
    const shuttingDown = subject.shutdown()
    await waitUntil(() => host.stops.length === 3)

    // A sequential shutdown would have invoked only the first stop here.
    expect(new Set(host.stops)).toEqual(new Set([0, 1, 2]))
    stops.resolve()
    await shuttingDown
    expect(coordinator.releases.sort()).toEqual([0, 1, 2])
    expect(coordinator.withdrawals).toBe(1)
  })

  it('keeps renewing leases until a slow shutdown stop finishes', async () => {
    const coordinator = new FakeCoordinator()
    const host = new ControlledHost()
    const subject = reconciler(coordinator, host)
    await subject.start()
    await waitUntil(() => host.shards.has(0))

    const stop = deferred()
    host.stopGate = stop.promise
    const shuttingDown = subject.shutdown()
    await waitUntil(() => host.stops.includes(0))

    // The worker is still draining: its lease must not run out meanwhile.
    const renewalsBefore = coordinator.renewals
    await waitUntil(() => coordinator.renewals >= renewalsBefore + 3)
    expect(coordinator.releases).toEqual([])

    stop.resolve()
    await shuttingDown
    expect(coordinator.releases).toEqual([0])
    expect(coordinator.withdrawals).toBe(1)
    // Liveness stopped with the shutdown.
    const renewalsAfter = coordinator.renewals
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(coordinator.renewals).toBe(renewalsAfter)
  })

  it('fences at the deadline while shutdown waits on in-flight work', async () => {
    const coordinator = new FakeCoordinator()
    const host = new ControlledHost()
    const start = deferred()
    host.startGates.set(1, start.promise)
    const subject = reconciler(coordinator, host, 2)
    await subject.start()
    await waitUntil(() => host.shards.has(0) && host.starts.includes(1))

    // Redis goes away while shutdown waits for the blocked start of shard 1.
    coordinator.failHeartbeats = Number.POSITIVE_INFINITY
    const shuttingDown = subject.shutdown()
    await waitUntil(() => !host.shards.has(0))
    expect(host.starts).toEqual([0, 1])

    start.resolve()
    await shuttingDown
    expect(host.shards.size).toBe(0)
  })

  it('retains leases across fencing and renews them on recovery', async () => {
    const coordinator = new StrictNxCoordinator()
    const host = new ControlledHost()
    const subject = reconciler(coordinator, host)
    await subject.start()
    await waitUntil(() => host.shards.has(0))

    // Outage past the fence deadline: shards stop, but Redis still holds
    // our id (no DEL on the fence path).
    coordinator.failHeartbeats = Number.POSITIVE_INFINITY
    await waitUntil(() => !host.shards.has(0))
    expect(coordinator.leases.has(0)).toBe(true)

    // Recovery must renew (not SET NX, which can't reacquire our own key).
    coordinator.failHeartbeats = 0
    await waitUntil(() => host.shards.has(0), {
      timeoutMillis: 2_000,
      intervalMillis: 10,
    })
    await subject.shutdown()
  })

  it('stops a spawn that finishes after the cluster fenced', async () => {
    const coordinator = new FakeCoordinator()
    const host = new ControlledHost()
    const start = deferred()
    host.startGate = start.promise
    const subject = reconciler(coordinator, host)
    await subject.start()
    await waitUntil(() => host.starts.length === 1)

    // Fence while the spawn is blocked; the post-spawn guard will stop it.
    coordinator.failHeartbeats = Number.POSITIVE_INFINITY
    await new Promise((resolve) => setTimeout(resolve, 150))

    start.resolve()
    await waitUntil(() => host.stops.includes(0), {
      timeoutMillis: 1_000,
      intervalMillis: 10,
    })
    // Fencing keeps the lease so recovery can renew it.
    expect(coordinator.releases).toEqual([])
    coordinator.failHeartbeats = 0
    await subject.shutdown()
  })
})
