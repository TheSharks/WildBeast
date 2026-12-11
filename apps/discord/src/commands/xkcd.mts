import { ApplyOptions } from '@sapphire/decorators'
import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import { buildXkcdMessage, fetchComic } from '../integrations/xkcd.mjs'
import { AppCommand } from '../structures/command.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { text } from '../utils/replies.mjs'

@ApplyOptions<Command.Options>({ cooldownDelay: 3_000 })
export class XkcdCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('xkcd')).addIntegerOption(
        (option) =>
          applyLocalizedBuilder(
            option,
            ...commandKeys('xkcdOptionNumber'),
          ).setMinValue(1),
      )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const number = interaction.options.getInteger('number') ?? undefined
    await interaction.deferReply()
    const comic = await fetchComic(number)
    if (!comic) {
      return interaction.editReply(
        await text(interaction, 'commands/xkcd:notFound', { number }),
      )
    }
    return interaction.editReply(await buildXkcdMessage(interaction, comic))
  }
}
