import type { ScheduledTask } from '@sapphire/plugin-scheduled-tasks'
import { AppScheduledTask } from '../structures/task.mjs'

/**
 * Uploads the icons the application is missing as application emojis. The
 * emojis belong to the application, not to a guild, so shard 0's worker
 * does it for the fleet. It runs at boot and once a day after that.
 */
export class EmojiSyncTask extends AppScheduledTask {
  public constructor(
    context: ScheduledTask.LoaderContext,
    options: ScheduledTask.Options,
  ) {
    super(context, {
      ...options,
      interval: 24 * 60 * 60 * 1_000,
      requiresShard: 0,
    })
  }

  protected override async execute() {
    const app = this.container.app
    const result = await app.emojis.sync(app.work.signal)
    if (result.created === 0 && result.failures.length === 0) return
    this.container.logger[result.failures.length > 0 ? 'warn' : 'info'](
      `Application emojis: ${result.present} present, ${result.created} uploaded, ${result.failures.length} failed`,
      ...result.failures.map(
        (failure) => `${failure.name}: ${String(failure.error)}`,
      ),
    )
  }
}

declare module '@sapphire/plugin-scheduled-tasks' {
  interface ScheduledTasks {
    emojiSync: never
  }
}
