import { container } from '@sapphire/framework'
import {
  type Client,
  DiscordAPIError,
  type RESTGetAPIChannelResult,
  Routes,
} from 'discord.js'
import type { Reminder, ReminderSender } from '../reminders/service.mjs'

export type ReminderFormatter = (
  language: string,
  key: string,
  values: Record<string, unknown>,
) => string

/** Reminder text in the language it was set in, without an interaction. */
export const reminderText: ReminderFormatter = (language, key, values) =>
  // A language can leave the build after a reminder was stored.
  container.i18n.getT(
    container.i18n.languages.has(language) ? language : 'en-US',
  )(key, values)

/**
 * Failures a retry cannot get past: every 4xx except a rate limit. That
 * covers closed DMs, which Discord refuses with 403 for a person and 400 for
 * a bot, a deleted channel and missing access. A reminder kept for a retry
 * holds a place in the delivery batch for a day, so only a failure that may
 * pass is retried.
 */
function permanent(error: unknown): error is DiscordAPIError {
  return (
    error instanceof DiscordAPIError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 429
  )
}

/**
 * Sends a reminder as a DM, and in the channel it was set in when the DM is
 * refused and its owner is still in that server. Both go over REST, so any
 * worker can deliver any reminder.
 */
export class DiscordReminders implements ReminderSender {
  public constructor(
    private readonly client: () => Client<true>,
    private readonly format: ReminderFormatter,
    /** The icon every reminder opens with. */
    private readonly icon: () => string,
  ) {}

  public async send(
    reminder: Reminder,
  ): Promise<'delivered' | 'undeliverable'> {
    const client = this.client()
    const userId = reminder.userId.toString()
    const values = {
      when: `<t:${Math.floor(reminder.createdAt.getTime() / 1_000)}:R>`,
      content: reminder.content,
    }
    let refusal: DiscordAPIError
    try {
      await client.users.send(userId, {
        content: `${this.icon()} ${this.format(
          reminder.language,
          'commands/remind:delivery',
          values,
        )}`,
        allowedMentions: { parse: [] },
      })
      return 'delivered'
    } catch (error) {
      if (!permanent(error)) throw error
      refusal = error
    }
    if (reminder.channelId !== null) {
      const channelId = reminder.channelId.toString()
      try {
        const channel = (await client.rest.get(
          Routes.channel(channelId),
        )) as RESTGetAPIChannelResult
        if ('guild_id' in channel && channel.guild_id) {
          // The owner can have left or been banned since. Discord answers 404
          // for a user who is not a member, and the text is not posted.
          await client.rest.get(Routes.guildMember(channel.guild_id, userId))
          await client.rest.post(Routes.channelMessages(channelId), {
            body: {
              content: `${this.icon()} ${this.format(
                reminder.language,
                'commands/remind:deliveryInChannel',
                { ...values, user: `<@${userId}>` },
              )}`,
              // The reminder's own text never pings; its owner does get one.
              allowed_mentions: { users: [userId] },
            },
          })
          return 'delivered'
        }
      } catch (error) {
        if (!permanent(error)) throw error
        refusal = error
      }
    }
    // The error object is not logged: its request body is the reminder's text.
    container.logger.warn(
      `Dropped reminder ${reminder.id} as undeliverable: ${refusal.message} (HTTP ${refusal.status}, code ${refusal.code})`,
    )
    return 'undeliverable'
  }
}
