import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import { icon } from '../emojis/icon.mjs'
import { AppCommand } from '../structures/command.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { text } from '../utils/replies.mjs'

export class CoinflipCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(
        builder,
        ...commandKeys('coinflip'),
      ).addIntegerOption((option) =>
        applyLocalizedBuilder(option, ...commandKeys('coinflipOptionTimes'))
          .setMinValue(1)
          .setMaxValue(100),
      )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const times = interaction.options.getInteger('times') ?? 1
    let heads = 0
    for (let i = 0; i < times; i++) if (Math.random() < 0.5) heads += 1
    if (times === 1) {
      return interaction.reply(
        `${icon('coin')} ${await text(
          interaction,
          heads === 1 ? 'commands/coinflip:heads' : 'commands/coinflip:tails',
        )}`,
      )
    }
    return interaction.reply(
      `${icon('coin')} ${await text(interaction, 'commands/coinflip:result', {
        heads,
        tails: times - heads,
      })}`,
    )
  }
}
