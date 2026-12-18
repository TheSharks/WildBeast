import { EventEmitter } from 'node:events'
import { container } from '@sapphire/framework'
import {
  type ScheduledTask,
  ScheduledTaskStore,
} from '@sapphire/plugin-scheduled-tasks'
import { silentLogger } from '@thesharks/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppServices } from '../src/runtime/services.mjs'
import { taskQueueName } from '../src/runtime/task-queue.mjs'
import { AppScheduledTask, TaskDeferred } from '../src/structures/task.mjs'
import { installFakeApp, loaderContext } from './helpers.mjs'

class FixtureTask extends AppScheduledTask {
  public runs = 0
  public constructor(requiresShard?: number) {
    super(loaderContext('metricsCollection', new ScheduledTaskStore()), {
      interval: 60_000,
      ...(requiresShard !== undefined ? { requiresShard } : {}),
    } as ScheduledTask.Options)
  }
  protected override execute() {
    this.runs += 1
    return 'ran'
  }
}

const shards = new Map<number, unknown>()
container.client = Object.assign(new EventEmitter(), {
  options: {},
  ws: { shards },
}) as never
container.logger = silentLogger

let app: AppServices

beforeEach(async () => {
  app = await installFakeApp({ config: { shardIds: [0] } })
  shards.clear()
  shards.set(0, {})
})

describe('replacement scheduled tasks', () => {
  it('only registers shard-bound schedules on the owner', () => {
    container.app.config.shardIds = [3]
    const task = new FixtureTask(0)
    const store = new ScheduledTaskStore()
    store.set(task.name, task)
    expect(store.repeatedTasks).toHaveLength(0)
    expect(new FixtureTask().interval).toBe(60_000)
    container.app.config.shardIds = []
    expect(new FixtureTask(0).interval).toBe(60_000)
  })

  it('keeps queues stable across shard moves and separates shard owners, epochs and bots', () => {
    const config = {
      shardIds: [0, 1],
      identifyKeyPrefix: 'bot-a',
      fleetKeyPrefix: 'epoch-1',
    }
    const queue = taskQueueName(config)
    expect(taskQueueName({ ...config, shardIds: [1, 0] })).toBe(queue)
    for (const change of [
      { shardIds: [2] },
      { identifyKeyPrefix: 'bot-b' },
      { fleetKeyPrefix: 'epoch-2' },
    ]) {
      expect(taskQueueName({ ...config, ...change })).not.toBe(queue)
    }
    expect(queue).not.toContain(':')
  })
  it('runs the body through the work scope with retrying job options', async () => {
    const task = new FixtureTask()
    await expect(task.run(undefined as never)).resolves.toBe('ran')
    expect(task.customJobOptions?.attempts).toBeGreaterThan(1)
  })

  it('defers instead of running while the runtime is not accepting work', async () => {
    const task = new FixtureTask(0)
    // A worker that has not logged in yet has no shards.
    shards.clear()
    app.work.close()
    await expect(task.run(undefined as never)).rejects.toBeInstanceOf(
      TaskDeferred,
    )
    expect(task.runs).toBe(0)
  })

  it('rejects cluster-dependent work if the worker loses its shard', async () => {
    const task = new FixtureTask(0)
    await expect(task.run(undefined as never)).resolves.toBe('ran')
    shards.clear()
    shards.set(3, {})
    await expect(task.run(undefined as never)).rejects.toThrow(
      'requires shard 0',
    )
    expect(task.runs).toBe(1)
  })

  it('skips the body when the task gate is off', async () => {
    vi.spyOn(app.flags, 'enabled').mockResolvedValueOnce(false)
    const task = new FixtureTask()
    await expect(task.run(undefined as never)).resolves.toBeUndefined()
    expect(task.runs).toBe(0)
  })
})
