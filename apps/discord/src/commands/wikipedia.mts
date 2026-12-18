import { ApplyOptions } from '@sapphire/decorators'
import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import {
  buildWikipediaMessage,
  fetchSummary,
  searchTitles,
} from '../integrations/wikipedia.mjs'
import { AppCommand } from '../structures/command.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { inlineCodeText } from '../utils/markdown.mjs'
import { text } from '../utils/replies.mjs'

@ApplyOptions<Command.Options>({ cooldownDelay: 3_000 })
export class WikipediaCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(
        builder,
        ...commandKeys('wikipedia'),
      ).addStringOption((option) =>
        applyLocalizedBuilder(option, ...commandKeys('wikipediaOptionQuery'))
          .setRequired(true)
          .setMaxLength(100)
          .setAutocomplete(true),
      )
    })
  }

  protected override async autocomplete(
    interaction: Command.AutocompleteInteraction,
  ) {
    const focused = interaction.options.getFocused().trim()
    if (focused.length === 0) return interaction.respond([])
    const titles = await searchTitles(focused, interaction.locale, 10).catch(
      () => [],
    )
    return interaction.respond(
      titles
        .filter((title) => title.length <= 100)
        .map((title) => ({ name: title, value: title })),
    )
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const query = interaction.options.getString('query', true)
    await interaction.deferReply()
    // An autocompleted value is already a title; typed text needs the search.
    const [title] = await searchTitles(query, interaction.locale, 1)
    if (!title) {
      return interaction.editReply({
        content: await text(interaction, 'commands/common:noResultsFor', {
          query: inlineCodeText(query),
        }),
        allowedMentions: { parse: [] },
      })
    }
    return interaction.editReply(
      await buildWikipediaMessage(
        interaction,
        await fetchSummary(title, interaction.locale),
      ),
    )
  }
}
