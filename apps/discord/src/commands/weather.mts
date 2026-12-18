import { ApplyOptions } from '@sapphire/decorators'
import type { Command } from '@sapphire/framework'
import {
  applyLocalizedBuilder,
  createLocalizedChoice,
} from '@sapphire/plugin-i18next'
import {
  buildWeatherMessage,
  fetchForecast,
  findPlace,
  type WeatherUnits,
} from '../integrations/weather.mjs'
import { AppCommand } from '../structures/command.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { inlineCodeText } from '../utils/markdown.mjs'
import { text } from '../utils/replies.mjs'

@ApplyOptions<Command.Options>({ cooldownDelay: 5_000 })
export class WeatherCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('weather'))
        .addStringOption((option) =>
          applyLocalizedBuilder(option, ...commandKeys('weatherOptionLocation'))
            .setRequired(true)
            .setMaxLength(100),
        )
        .addStringOption((option) =>
          applyLocalizedBuilder(
            option,
            ...commandKeys('weatherOptionUnits'),
          ).setChoices(
            createLocalizedChoice('commands/names:weatherUnitsMetric', {
              value: 'metric',
            }),
            createLocalizedChoice('commands/names:weatherUnitsImperial', {
              value: 'imperial',
            }),
          ),
        )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const query = interaction.options.getString('location', true)
    // Fahrenheit and miles are the everyday units only for US English.
    const units: WeatherUnits =
      (interaction.options.getString('units') as WeatherUnits | null) ??
      (interaction.locale === 'en-US' ? 'imperial' : 'metric')
    await interaction.deferReply()
    const place = await findPlace(query, interaction.locale)
    if (!place) {
      return interaction.editReply({
        content: await text(interaction, 'commands/common:noResultsFor', {
          query: inlineCodeText(query),
        }),
        allowedMentions: { parse: [] },
      })
    }
    return interaction.editReply(
      await buildWeatherMessage(
        interaction,
        place,
        await fetchForecast(place, units),
      ),
    )
  }
}
