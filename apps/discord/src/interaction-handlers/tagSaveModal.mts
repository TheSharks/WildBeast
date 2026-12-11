import { ApplyOptions } from '@sapphire/decorators'
import { InteractionHandlerTypes } from '@sapphire/framework'
import type { ModalSubmitInteraction } from 'discord.js'
import {
  GatedCommandInteractionHandler,
  type GatedCommandInteractionHandlerOptions,
} from '../structures/interactionHandler.mjs'
import {
  createTagAndReply,
  TAG_SAVE_CONTENT_FIELD,
  TAG_SAVE_MODAL_ID,
  TAG_SAVE_NAME_FIELD,
} from '../tags/save.mjs'

/** The form the "Save as tag" message command opens. */
@ApplyOptions<GatedCommandInteractionHandlerOptions>({
  interactionHandlerType: InteractionHandlerTypes.ModalSubmit,
  command: 'tag',
})
export class TagSaveModalHandler extends GatedCommandInteractionHandler {
  public override parse(interaction: ModalSubmitInteraction) {
    return interaction.customId === TAG_SAVE_MODAL_ID &&
      interaction.inCachedGuild()
      ? this.some()
      : this.none()
  }

  protected override execute(interaction: ModalSubmitInteraction<'cached'>) {
    return createTagAndReply(
      this.container.app,
      interaction,
      interaction.fields.getTextInputValue(TAG_SAVE_NAME_FIELD),
      interaction.fields.getTextInputValue(TAG_SAVE_CONTENT_FIELD),
    )
  }
}
