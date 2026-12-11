import type { Command } from '@sapphire/framework'
import {
  applyLocalizedBuilder,
  createLocalizedChoice,
} from '@sapphire/plugin-i18next'
import { icon } from '../emojis/icon.mjs'
import { AppCommand } from '../structures/command.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { text } from '../utils/replies.mjs'

const MOVES = ['rock', 'paper', 'scissors'] as const
type Move = (typeof MOVES)[number]

/** Each move beats the one it maps to. */
const BEATS: Record<Move, Move> = {
  rock: 'scissors',
  paper: 'rock',
  scissors: 'paper',
}

const NAMES = {
  rock: 'commands/names:rpsMoveRock',
  paper: 'commands/names:rpsMovePaper',
  scissors: 'commands/names:rpsMoveScissors',
} as const satisfies Record<Move, string>

export class RpsCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('rps')).addStringOption(
        (option) =>
          applyLocalizedBuilder(option, ...commandKeys('rpsOptionMove'))
            .setRequired(true)
            .setChoices(
              createLocalizedChoice('commands/names:rpsMoveRock', {
                value: 'rock',
              }),
              createLocalizedChoice('commands/names:rpsMovePaper', {
                value: 'paper',
              }),
              createLocalizedChoice('commands/names:rpsMoveScissors', {
                value: 'scissors',
              }),
            ),
      )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const mine = interaction.options.getString('move', true) as Move
    const theirs = MOVES[Math.floor(Math.random() * MOVES.length)]
    // The three hand icons look alike at chat size, so each gets its name.
    const move = async (value: Move) =>
      `${icon(value)} ${await text(interaction, NAMES[value])}`
    const moves = { user: await move(mine), bot: await move(theirs) }
    if (mine === theirs)
      return interaction.reply(
        await text(interaction, 'commands/rps:tie', moves),
      )
    return interaction.reply(
      await text(
        interaction,
        BEATS[mine] === theirs ? 'commands/rps:win' : 'commands/rps:lose',
        moves,
      ),
    )
  }
}
