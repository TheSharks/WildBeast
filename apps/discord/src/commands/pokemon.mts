import { ApplyOptions } from '@sapphire/decorators'
import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import {
  buildPokemonMessage,
  fetchSpecies,
  findPokemon,
} from '../integrations/pokemon.mjs'
import { AppCommand } from '../structures/command.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { inlineCodeText } from '../utils/markdown.mjs'
import { text } from '../utils/replies.mjs'

@ApplyOptions<Command.Options>({ cooldownDelay: 3_000 })
export class PokemonCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('pokemon')).addStringOption(
        (option) =>
          applyLocalizedBuilder(option, ...commandKeys('pokemonOptionName'))
            .setRequired(true)
            .setMaxLength(50),
      )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const query = interaction.options.getString('name', true)
    await interaction.deferReply()
    const pokemon = await findPokemon(query)
    if (!pokemon) {
      return interaction.editReply({
        content: await text(interaction, 'commands/common:noResultsFor', {
          query: inlineCodeText(query),
        }),
        allowedMentions: { parse: [] },
      })
    }
    // The species adds the display name and Pokédex text; the card works without it.
    const species = await fetchSpecies(pokemon).catch(() => undefined)
    return interaction.editReply(
      await buildPokemonMessage(interaction, pokemon, species),
    )
  }
}
