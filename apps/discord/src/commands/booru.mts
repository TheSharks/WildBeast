import { ApplyOptions } from '@sapphire/decorators'
import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder, resolveKey } from '@sapphire/plugin-i18next'
import type { Subcommand } from '@sapphire/plugin-subcommands'
import type { SlashCommandStringOption } from 'discord.js'
import {
  BOORU_QUERY_MAX_LENGTH,
  type BooruSiteName,
  booruSites,
  buildBooruPage,
  isBooruSiteName,
} from '../integrations/booru.mjs'
import { AppSubcommand } from '../structures/command.mjs'

@ApplyOptions<Subcommand.Options>({
  cooldownDelay: 3_000,
  subcommands: [{ name: 'e926', chatInputRun: 'chatInputE926' }],
})
export class BooruCommand extends AppSubcommand {
  public override registerApplicationCommands(registry: Subcommand.Registry) {
    const queryOption = (option: SlashCommandStringOption) =>
      applyLocalizedBuilder(
        option,
        'commands/names:booruOptionQuery',
        'commands/descriptions:booruOptionQuery',
      )
        .setRequired(true)
        .setMaxLength(BOORU_QUERY_MAX_LENGTH)
        .setAutocomplete(true)
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(
        builder,
        'commands/names:booru',
        'commands/descriptions:booru',
      ).addSubcommand((sub) =>
        applyLocalizedBuilder(
          sub,
          'commands/names:booruE926',
          'commands/descriptions:booruE926',
        ).addStringOption(queryOption),
      )
    })
  }

  protected override async autocomplete(
    interaction: Command.AutocompleteInteraction,
  ) {
    const site = interaction.options.getSubcommand(false)
    if (!site || !isBooruSiteName(site)) return interaction.respond([])
    // Complete the word being typed; keep the entered tags in front.
    const chunks = interaction.options.getFocused().split(' ')
    const term = chunks.pop() ?? ''
    if (term.length === 0) return interaction.respond([])
    const hits = await booruSites[site].autocomplete(term).catch(() => [])
    return interaction.respond(
      hits
        .map((hit) => [...chunks, hit].join(' ').trim())
        .filter(
          (value) => value.length > 0 && value.length <= BOORU_QUERY_MAX_LENGTH,
        )
        .slice(0, 25)
        .map((value) => ({ name: value, value })),
    )
  }

  public chatInputE926(interaction: Subcommand.ChatInputCommandInteraction) {
    return this.runSite(interaction, 'e926')
  }

  private async runSite(
    interaction: Subcommand.ChatInputCommandInteraction,
    site: BooruSiteName,
  ) {
    const query = interaction.options.getString('query', true)
    await interaction.deferReply()
    const posts = await booruSites[site].search(query)
    if (posts.length === 0) {
      return interaction.editReply({
        content: (await resolveKey(
          interaction,
          'commands/common:noResultsFor',
          {
            // Escape backticks to block formatting breakout.
            query: query.replace(/`/g, '\\`'),
          },
        )) as string,
        allowedMentions: { parse: [] },
      })
    }
    return interaction.editReply(
      await buildBooruPage(interaction, site, query, posts, 0),
    )
  }
}
