import { ApplyOptions } from '@sapphire/decorators'
import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import { buildAnimeMessage, findAnime } from '../integrations/anime.mjs'
import { AppCommand } from '../structures/command.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { inlineCodeText } from '../utils/markdown.mjs'
import { text } from '../utils/replies.mjs'

@ApplyOptions<Command.Options>({ cooldownDelay: 5_000 })
export class AnimeCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('anime')).addStringOption(
        (option) =>
          applyLocalizedBuilder(option, ...commandKeys('animeOptionTitle'))
            .setRequired(true)
            .setMaxLength(100),
      )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const title = interaction.options.getString('title', true)
    await interaction.deferReply()
    const anime = await findAnime(title)
    if (!anime) {
      return interaction.editReply({
        content: await text(interaction, 'commands/common:noResultsFor', {
          query: inlineCodeText(title),
        }),
        allowedMentions: { parse: [] },
      })
    }
    return interaction.editReply(await buildAnimeMessage(interaction, anime))
  }
}
