import { container } from '@sapphire/framework'
import {
  type Client,
  DiscordAPIError,
  RESTJSONErrorCodes,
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
 * Failures a retry cannot get past: closed DMs, a deleted channel, missing
 * access. Discord refuses a DM with 403 for a person and 400 for a bot, so
 * that one is recognized by its code.
 */
function permanent(error: unknown): boolean {
  return (
    error instanceof DiscordAPIError &&
    (error.status === 403 ||
      error.status === 404 ||
      error.code === RESTJSONErrorCodes.CannotSendMessagesToThisUser)
  )
}

/**
 * Sends a reminder as a DM, and in the channel it was set in when the DM is
 * refused. Both go over REST, so any worker can deliver any reminder.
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
    }
    if (reminder.channelId === null) return 'undeliverable'
    try {
      await client.rest.post(
        Routes.channelMessages(reminder.channelId.toString()),
        {
          body: {
            content: `${this.icon()} ${this.format(
              reminder.language,
              'commands/remind:deliveryInChannel',
              { ...values, user: `<@${userId}>` },
            )}`,
            // The reminder's own text never pings; its owner does get one.
            allowed_mentions: { users: [userId] },
          },
        },
      )
      return 'delivered'
    } catch (error) {
      if (permanent(error)) return 'undeliverable'
      throw error
    }
  }
}
