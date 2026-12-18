import { ApplyOptions } from '@sapphire/decorators'
import type { ListenerOptions } from '@sapphire/framework'
import { Listener } from '@sapphire/framework'
import type { Client } from 'discord.js'
import { Events } from 'discord.js'
import { TASK_JOB_OPTIONS } from '../../structures/task.mjs'

/**
 * Every worker learns which icons the application has as emojis. Shard 0's
 * worker also uploads the missing ones right away instead of waiting for the
 * daily task.
 */
@ApplyOptions<ListenerOptions>({
  name: 'emojisBoot',
  event: Events.ClientReady,
  once: true,
})
export class EmojisBootListener extends Listener {
  public async run(client: Client<true>) {
    try {
      await this.container.app.emojis.refresh()
    } catch (error) {
      this.container.logger.warn(
        'Could not load application emojis; replies use Unicode emojis until a retry succeeds',
        error,
      )
    }
    if (!client.ws.shards.has(0)) return
    try {
      await this.container.tasks.create('emojiSync', {
        repeated: false,
        delay: 0,
        customJobOptions: {
          ...TASK_JOB_OPTIONS,
          jobId: `emojiSync:boot:${Date.now()}`,
        },
      })
    } catch (error) {
      this.container.logger.warn(
        'Could not enqueue the emoji upload; the daily run covers it',
        error,
      )
    }
  }
}
