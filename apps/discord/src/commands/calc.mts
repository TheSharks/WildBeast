import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import { escapeInlineCode, MessageFlags } from 'discord.js'
import { AppCommand } from '../structures/command.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { evaluate, MathError } from '../utils/math.mjs'
import { text } from '../utils/replies.mjs'

/** Trim binary floating point noise: 0.1 + 0.2 shows as 0.3. */
function format(value: number): string {
  if (!Number.isFinite(value)) return String(value)
  return String(Number.parseFloat(value.toPrecision(12)))
}

export class CalcCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('calc')).addStringOption(
        (option) =>
          applyLocalizedBuilder(option, ...commandKeys('calcOptionExpression'))
            .setRequired(true)
            .setMaxLength(200),
      )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const expression = interaction.options.getString('expression', true)
    let result: number
    try {
      result = evaluate(expression)
    } catch (error) {
      if (!(error instanceof MathError)) throw error
      return interaction.reply({
        content: await text(
          interaction,
          error.reason === 'unknown'
            ? 'commands/calc:unknownName'
            : 'commands/calc:invalid',
          { name: error.message },
        ),
        flags: MessageFlags.Ephemeral,
        allowedMentions: { parse: [] },
      })
    }
    return interaction.reply({
      content: await text(interaction, 'commands/calc:result', {
        expression: escapeInlineCode(expression),
        result: Number.isNaN(result)
          ? await text(interaction, 'commands/calc:undefined')
          : format(result),
      }),
      allowedMentions: { parse: [] },
    })
  }
}
