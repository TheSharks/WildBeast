import { ApplyOptions } from '@sapphire/decorators'
import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder, fetchLanguage } from '@sapphire/plugin-i18next'
import type { Subcommand } from '@sapphire/plugin-subcommands'
import { MessageFlags } from 'discord.js'
import {
  subjectFromInteraction,
  tierForSubject,
} from '../premium/interaction.mjs'
import { upsellForLimit } from '../premium/upsell.mjs'
import { AppSubcommand } from '../structures/command.mjs'
import { parseDuration } from '../utils/duration.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { clip } from '../utils/markdown.mjs'
import { text } from '../utils/replies.mjs'

type Interaction = Subcommand.ChatInputCommandInteraction

const MAX_CONTENT_LENGTH = 1_000
/** Discord shows at most 25 choices of 100 characters each. */
const MAX_CHOICES = 25
const PREVIEW_LENGTH = 80
/** Keeps 25 listed reminders and their timestamps under 2,000 characters. */
const LIST_PREVIEW_LENGTH = 50

@ApplyOptions<Subcommand.Options>({
  cooldownDelay: 3_000,
  subcommands: [
    { name: 'set', chatInputRun: 'chatInputSet' },
    { name: 'list', chatInputRun: 'chatInputList' },
    { name: 'cancel', chatInputRun: 'chatInputCancel' },
  ],
})
export class RemindCommand extends AppSubcommand {
  public override registerApplicationCommands(registry: Subcommand.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('remind'))
        .addSubcommand((set) =>
          applyLocalizedBuilder(set, ...commandKeys('remindSet'))
            .addStringOption((option) =>
              applyLocalizedBuilder(option, ...commandKeys('remindOptionIn'))
                .setRequired(true)
                .setMaxLength(100),
            )
            .addStringOption((option) =>
              applyLocalizedBuilder(option, ...commandKeys('remindOptionAbout'))
                .setRequired(true)
                .setMaxLength(MAX_CONTENT_LENGTH),
            ),
        )
        .addSubcommand((list) =>
          applyLocalizedBuilder(list, ...commandKeys('remindList')),
        )
        .addSubcommand((cancel) =>
          applyLocalizedBuilder(
            cancel,
            ...commandKeys('remindCancel'),
          ).addIntegerOption((option) =>
            applyLocalizedBuilder(
              option,
              ...commandKeys('remindOptionReminder'),
            )
              .setRequired(true)
              .setAutocomplete(true),
          ),
        )
    })
  }

  protected override async autocomplete(
    interaction: Command.AutocompleteInteraction,
  ) {
    try {
      const reminders = await this.container.app.reminders.list(
        BigInt(interaction.user.id),
      )
      const focused = interaction.options.getFocused().toLowerCase()
      return interaction.respond(
        reminders
          .filter((reminder) =>
            reminder.content.toLowerCase().includes(focused),
          )
          .slice(0, MAX_CHOICES)
          .map((reminder) => ({
            name: clip(reminder.content.replace(/\s+/g, ' '), 100),
            value: reminder.id,
          })),
      )
    } catch {
      return interaction.respond([])
    }
  }

  public async chatInputSet(interaction: Interaction) {
    const delayMs = parseDuration(interaction.options.getString('in', true))
    if (delayMs === undefined)
      return this.reply(interaction, 'commands/remind:invalidDuration')
    const subject = subjectFromInteraction(interaction)
    const outcome = await this.container.app.reminders.create(subject, {
      content: interaction.options.getString('about', true),
      delayMs,
      // Only a guild the bot is in has a channel it can post to later.
      channelId: interaction.inCachedGuild()
        ? BigInt(interaction.channelId)
        : null,
      language: await fetchLanguage(interaction),
    })
    switch (outcome.kind) {
      case 'outOfRange':
        return this.reply(interaction, 'commands/remind:outOfRange')
      case 'limit':
        return interaction.reply({
          content: await text(interaction, 'commands/remind:limitReached', {
            limit: outcome.limit,
          }),
          components: upsellForLimit(
            this.container.app.config.premiumCatalog,
            'reminders.maxPerUser',
            tierForSubject(this.container.app.premium, subject, 'user'),
            subject.guildId,
          ),
          flags: MessageFlags.Ephemeral,
        })
      case 'created':
        return this.reply(interaction, 'commands/remind:created', {
          when: `<t:${Math.floor(outcome.reminder.dueAt.getTime() / 1_000)}:R>`,
        })
    }
  }

  public async chatInputList(interaction: Interaction) {
    const reminders = await this.container.app.reminders.list(
      BigInt(interaction.user.id),
    )
    if (reminders.length === 0)
      return this.reply(interaction, 'commands/remind:none')
    const lines = reminders.slice(0, MAX_CHOICES).map((reminder) => {
      const due = Math.floor(reminder.dueAt.getTime() / 1_000)
      return `- <t:${due}:R>: ${clip(reminder.content.replace(/\s+/g, ' '), LIST_PREVIEW_LENGTH)}`
    })
    return interaction.reply({
      content: [
        await text(interaction, 'commands/remind:list', {
          count: reminders.length,
        }),
        ...lines,
      ].join('\n'),
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    })
  }

  public async chatInputCancel(interaction: Interaction) {
    const removed = await this.container.app.reminders.cancel(
      BigInt(interaction.user.id),
      interaction.options.getInteger('reminder', true),
    )
    return removed
      ? this.reply(interaction, 'commands/remind:cancelled', {
          content: clip(removed.content.replace(/\s+/g, ' '), PREVIEW_LENGTH),
        })
      : this.reply(interaction, 'commands/remind:notFound')
  }

  private async reply(
    interaction: Interaction,
    key: string,
    values?: Record<string, unknown>,
  ) {
    return interaction.reply({
      content: await text(interaction, key, values),
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    })
  }
}
