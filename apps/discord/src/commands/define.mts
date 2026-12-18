import { ApplyOptions } from '@sapphire/decorators'
import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import {
  buildDictionaryMessage,
  fetchEntries,
} from '../integrations/dictionary.mjs'
import { AppCommand } from '../structures/command.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { inlineCodeText } from '../utils/markdown.mjs'
import { text } from '../utils/replies.mjs'

@ApplyOptions<Command.Options>({ cooldownDelay: 3_000 })
export class DefineCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('define')).addStringOption(
        (option) =>
          applyLocalizedBuilder(option, ...commandKeys('defineOptionWord'))
            .setRequired(true)
            .setMaxLength(100),
      )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const word = interaction.options.getString('word', true).trim()
    await interaction.deferReply()
    const [entry] = await fetchEntries(word)
    if (!entry) {
      return interaction.editReply({
        content: await text(interaction, 'commands/common:noResultsFor', {
          query: inlineCodeText(word),
        }),
        allowedMentions: { parse: [] },
      })
    }
    return interaction.editReply(
      await buildDictionaryMessage(interaction, entry),
    )
  }
}
