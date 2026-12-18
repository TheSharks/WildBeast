import { ApplyOptions } from '@sapphire/decorators'
import type { Command } from '@sapphire/framework'
import {
  applyLocalizedBuilder,
  createLocalizedChoice,
} from '@sapphire/plugin-i18next'
import {
  buildTriviaMessage,
  TRIVIA_CATEGORIES,
  TRIVIA_DIFFICULTIES,
  type TriviaDifficulty,
  takeQuestion,
} from '../integrations/trivia.mjs'
import { AppCommand } from '../structures/command.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { text } from '../utils/replies.mjs'

@ApplyOptions<Command.Options>({ cooldownDelay: 3_000 })
export class TriviaCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('trivia'))
        .addIntegerOption((option) =>
          applyLocalizedBuilder(
            option,
            ...commandKeys('triviaOptionCategory'),
          ).setChoices(
            [...TRIVIA_CATEGORIES].map(([value, name]) => ({ name, value })),
          ),
        )
        .addStringOption((option) =>
          applyLocalizedBuilder(
            option,
            ...commandKeys('triviaOptionDifficulty'),
          ).setChoices(
            createLocalizedChoice('commands/names:triviaDifficultyEasy', {
              value: 'easy',
            }),
            createLocalizedChoice('commands/names:triviaDifficultyMedium', {
              value: 'medium',
            }),
            createLocalizedChoice('commands/names:triviaDifficultyHard', {
              value: 'hard',
            }),
          ),
        )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const category = interaction.options.getInteger('category')
    const difficulty = interaction.options.getString('difficulty')
    await interaction.deferReply()
    const question = await takeQuestion(
      category !== null && TRIVIA_CATEGORIES.has(category) ? category : null,
      TRIVIA_DIFFICULTIES.includes(difficulty as TriviaDifficulty)
        ? (difficulty as TriviaDifficulty)
        : null,
    )
    if (!question) {
      return interaction.editReply(
        await text(interaction, 'commands/trivia:unavailable'),
      )
    }
    return interaction.editReply(
      await buildTriviaMessage(interaction, question),
    )
  }
}
