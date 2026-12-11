import { ApplyOptions } from '@sapphire/decorators'
import { InteractionHandlerTypes } from '@sapphire/framework'
import {
  type ButtonInteraction,
  ComponentType,
  MessageFlags,
  type TopLevelComponent,
} from 'discord.js'
import { icon } from '../emojis/icon.mjs'
import { TRIVIA_CUSTOM_ID_PREFIX } from '../integrations/trivia.mjs'
import {
  GatedCommandInteractionHandler,
  type GatedCommandInteractionHandlerOptions,
} from '../structures/interactionHandler.mjs'
import { text } from '../utils/replies.mjs'

const ANSWER = /^(\d):([01])$/

/** The label of the button marked correct, read back from the message. */
function correctAnswer(components: readonly TopLevelComponent[]): string {
  for (const component of components) {
    if (component.type !== ComponentType.Container) continue
    for (const child of component.components) {
      if (child.type !== ComponentType.ActionRow) continue
      for (const button of child.components) {
        if (
          button.type === ComponentType.Button &&
          button.customId?.startsWith(TRIVIA_CUSTOM_ID_PREFIX) &&
          button.customId.endsWith(':1')
        )
          return button.label ?? ''
      }
    }
  }
  return ''
}

/**
 * Judges a /trivia answer. The verdict is only shown to whoever clicked, so
 * everyone who sees the question can answer it.
 */
@ApplyOptions<GatedCommandInteractionHandlerOptions>({
  interactionHandlerType: InteractionHandlerTypes.Button,
  command: 'trivia',
})
export class TriviaAnswerHandler extends GatedCommandInteractionHandler {
  public override parse(interaction: ButtonInteraction) {
    if (!interaction.customId.startsWith(TRIVIA_CUSTOM_ID_PREFIX))
      return this.none()
    const match = ANSWER.exec(
      interaction.customId.slice(TRIVIA_CUSTOM_ID_PREFIX.length),
    )
    return match ? this.some(match[2] === '1') : this.none()
  }

  protected override async execute(
    interaction: ButtonInteraction,
    correct: boolean,
  ) {
    return interaction.reply({
      content: correct
        ? `${icon('correct')} ${await text(interaction, 'commands/trivia:correct')}`
        : `${icon('incorrect')} ${await text(
            interaction,
            'commands/trivia:incorrect',
            { answer: correctAnswer(interaction.message.components) },
          )}`,
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    })
  }
}
