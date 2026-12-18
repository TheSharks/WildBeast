import { ApplyOptions } from '@sapphire/decorators'
import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import type { Subcommand } from '@sapphire/plugin-subcommands'
import { MessageFlags } from 'discord.js'
import { AppSubcommand } from '../structures/command.mjs'
import { parseDuration } from '../utils/duration.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { text } from '../utils/replies.mjs'
import { isTimeZone, TIME_ZONES } from '../utils/time.mjs'

/** Discord's timestamp styles, in the order its documentation lists them. */
const STYLES = ['t', 'T', 'd', 'D', 'f', 'F', 'R'] as const
const DATE = /^(\d{4})-(\d{1,2})-(\d{1,2})$/
const TIME = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/
/** Discord renders timestamps up to the year 275760; this stays well inside. */
const MAX_OFFSET_MS = 100 * 365 * 24 * 60 * 60 * 1_000

@ApplyOptions<Subcommand.Options>({
  subcommands: [
    { name: 'at', chatInputRun: 'chatInputAt' },
    { name: 'in', chatInputRun: 'chatInputIn' },
  ],
})
export class TimestampCommand extends AppSubcommand {
  public override registerApplicationCommands(registry: Subcommand.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('timestamp'))
        .addSubcommand((at) =>
          applyLocalizedBuilder(at, ...commandKeys('timestampAt'))
            .addStringOption((option) =>
              applyLocalizedBuilder(
                option,
                ...commandKeys('timestampOptionTime'),
              )
                .setRequired(true)
                .setMaxLength(8),
            )
            .addStringOption((option) =>
              applyLocalizedBuilder(
                option,
                ...commandKeys('timestampOptionDate'),
              ).setMaxLength(10),
            )
            .addStringOption((option) =>
              applyLocalizedBuilder(
                option,
                ...commandKeys('timestampOptionTimezone'),
              )
                .setMaxLength(64)
                .setAutocomplete(true),
            ),
        )
        .addSubcommand((relative) =>
          applyLocalizedBuilder(
            relative,
            ...commandKeys('timestampIn'),
          ).addStringOption((option) =>
            applyLocalizedBuilder(
              option,
              ...commandKeys('timestampOptionDuration'),
            )
              .setRequired(true)
              .setMaxLength(100),
          ),
        )
    })
  }

  protected override async autocomplete(
    interaction: Command.AutocompleteInteraction,
  ) {
    const focused = interaction.options
      .getFocused()
      .toLowerCase()
      .replace(/\s+/g, '_')
    return interaction.respond(
      TIME_ZONES.filter((zone) => zone.toLowerCase().includes(focused))
        .slice(0, 25)
        .map((zone) => ({ name: zone, value: zone })),
    )
  }

  public async chatInputAt(
    interaction: Subcommand.ChatInputCommandInteraction,
  ) {
    const zone = interaction.options.getString('timezone') ?? 'UTC'
    if (!isTimeZone(zone))
      return this.invalid(interaction, 'commands/timestamp:invalidTimezone')
    const time = TIME.exec(interaction.options.getString('time', true).trim())
    if (!time)
      return this.invalid(interaction, 'commands/timestamp:invalidTime')
    const dateInput = interaction.options.getString('date')?.trim()
    const date = dateInput ? DATE.exec(dateInput) : null
    if (dateInput && !date)
      return this.invalid(interaction, 'commands/timestamp:invalidDate')

    // `reject` refuses what a real clock never shows, such as 25:00 or
    // February 30. The default would clamp them to 23:00 and February 28.
    const strict = { overflow: 'reject' } as const
    let plainTime: Temporal.PlainTime
    try {
      plainTime = Temporal.PlainTime.from(
        {
          hour: Number(time[1]),
          minute: Number(time[2]),
          second: Number(time[3] ?? 0),
        },
        strict,
      )
    } catch {
      return this.invalid(interaction, 'commands/timestamp:invalidTime')
    }
    let plainDate: Temporal.PlainDate
    try {
      plainDate = date
        ? Temporal.PlainDate.from(
            {
              year: Number(date[1]),
              month: Number(date[2]),
              day: Number(date[3]),
            },
            strict,
          )
        : Temporal.Now.plainDateISO(zone)
    } catch {
      return this.invalid(interaction, 'commands/timestamp:invalidDate')
    }
    // A time skipped by a clock change resolves to the same time after the
    // gap, so 02:30 becomes 03:30. A repeated time resolves to its first
    // occurrence.
    const instant = plainDate.toZonedDateTime({ timeZone: zone, plainTime })
    return this.show(interaction, instant.epochMilliseconds)
  }

  public async chatInputIn(
    interaction: Subcommand.ChatInputCommandInteraction,
  ) {
    const duration = parseDuration(
      interaction.options.getString('duration', true),
    )
    if (duration === undefined || duration > MAX_OFFSET_MS)
      return this.invalid(interaction, 'commands/timestamp:invalidDuration')
    return this.show(interaction, Date.now() + duration)
  }

  /** Every style, rendered and as the markup to copy. */
  private async show(
    interaction: Subcommand.ChatInputCommandInteraction,
    instant: number,
  ) {
    const seconds = Math.floor(instant / 1_000)
    return interaction.reply({
      content: [
        await text(interaction, 'commands/timestamp:result'),
        ...STYLES.map((style) => {
          const markup = `<t:${seconds}:${style}>`
          return `${markup} \`${markup}\``
        }),
      ].join('\n'),
      flags: MessageFlags.Ephemeral,
    })
  }

  private async invalid(
    interaction: Subcommand.ChatInputCommandInteraction,
    key: string,
  ) {
    return interaction.reply({
      content: await text(interaction, key),
      flags: MessageFlags.Ephemeral,
    })
  }
}
