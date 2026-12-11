import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import { MessageFlags } from 'discord.js'
import { AppCommand } from '../structures/command.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { text } from '../utils/replies.mjs'

export class ChooseCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('choose')).addStringOption(
        (option) =>
          applyLocalizedBuilder(option, ...commandKeys('chooseOptionOptions'))
            .setRequired(true)
            .setMaxLength(1_000),
      )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const options = interaction.options
      .getString('options', true)
      .split(/[,|]/)
      .map((option) => option.trim())
      .filter((option) => option.length > 0)
    if (options.length < 2) {
      return interaction.reply({
        content: await text(interaction, 'commands/choose:tooFew'),
        flags: MessageFlags.Ephemeral,
      })
    }
    return interaction.reply({
      content: await text(interaction, 'commands/choose:result', {
        choice: options[Math.floor(Math.random() * options.length)],
      }),
      allowedMentions: { parse: [] },
    })
  }
}
