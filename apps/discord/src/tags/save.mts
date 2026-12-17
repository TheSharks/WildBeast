import type { Command } from '@sapphire/framework'
import {
  LabelBuilder,
  MessageFlags,
  ModalBuilder,
  type ModalSubmitInteraction,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js'
import {
  subjectFromInteraction,
  tierForSubject,
} from '../premium/interaction.mjs'
import { upsellForLimit } from '../premium/upsell.mjs'
import type { AppServices } from '../runtime/services.mjs'
import { clip } from '../utils/markdown.mjs'
import { text } from '../utils/replies.mjs'
import { MAX_TAG_CONTENT_LENGTH } from './model.mjs'
import type { TagActor } from './service.mjs'

export const TAG_SAVE_MODAL_ID = 'tag:save'
export const TAG_SAVE_NAME_FIELD = 'name'
export const TAG_SAVE_CONTENT_FIELD = 'content'

type TagInteraction =
  | Command.ChatInputCommandInteraction<'cached'>
  | Command.ContextMenuCommandInteraction<'cached'>
  | ModalSubmitInteraction<'cached'>

export function tagActor(interaction: TagInteraction): TagActor {
  const subject = subjectFromInteraction(interaction)
  return {
    guildId: BigInt(interaction.guildId),
    userId: subject.userId,
    // Promoting is guild administration, not an authorship perk.
    canManageGuild:
      interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild) ??
      false,
    grants: subject.grants,
  }
}

/** The "Save as tag" form: a name to pick and the message text to adjust. */
export async function buildSaveTagModal(
  interaction: Command.ContextMenuCommandInteraction,
  content: string,
) {
  return new ModalBuilder()
    .setCustomId(TAG_SAVE_MODAL_ID)
    .setTitle(await text(interaction, 'commands/tag:saveTitle'))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel(await text(interaction, 'commands/tag:saveName'))
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId(TAG_SAVE_NAME_FIELD)
            .setStyle(TextInputStyle.Short)
            .setMinLength(1)
            .setMaxLength(32)
            .setRequired(true),
        ),
      new LabelBuilder()
        .setLabel(await text(interaction, 'commands/tag:saveContent'))
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId(TAG_SAVE_CONTENT_FIELD)
            .setStyle(TextInputStyle.Paragraph)
            .setValue(clip(content, MAX_TAG_CONTENT_LENGTH))
            .setMaxLength(MAX_TAG_CONTENT_LENGTH)
            .setRequired(true),
        ),
    )
}

/** Create a tag and tell the invoker how it went. */
export async function createTagAndReply(
  app: AppServices,
  interaction:
    | Command.ChatInputCommandInteraction<'cached'>
    | ModalSubmitInteraction<'cached'>,
  name: string,
  content: string,
) {
  const reply = async (key: string, values: Record<string, unknown>) =>
    interaction.reply({
      content: await text(interaction, key, values),
      flags: MessageFlags.Ephemeral,
      allowedMentions: { parse: [] },
    })
  const outcome = await app.tags.create(tagActor(interaction), name, content)
  switch (outcome.kind) {
    case 'invalidName':
      return reply('commands/tag:invalidName', { name })
    case 'tooLong':
      return reply('commands/tag:contentTooLong', {
        limit: MAX_TAG_CONTENT_LENGTH,
      })
    case 'limit': {
      const subject = subjectFromInteraction(interaction)
      return interaction.reply({
        content: await text(interaction, 'commands/tag:limitReached', {
          limit: outcome.limit,
        }),
        components: upsellForLimit(
          app.config.premiumCatalog,
          'tags.maxPerGuild',
          tierForSubject(app.premium, subject, 'guild'),
          subject.guildId,
        ),
        flags: MessageFlags.Ephemeral,
      })
    }
    case 'exists':
      return reply('commands/tag:alreadyExists', { name: name.trim() })
    case 'created':
      return reply('commands/tag:created', { name: outcome.tag.name })
  }
}
