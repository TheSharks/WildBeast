import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  escapeMarkdown,
  GuildMember,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  TextDisplayBuilder,
} from 'discord.js'
import { AppCommand } from '../structures/command.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { text } from '../utils/replies.mjs'

const SIZE = 1024

export class AvatarCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('avatar')).addUserOption(
        (option) =>
          applyLocalizedBuilder(option, ...commandKeys('avatarOptionUser')),
      )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const chosen = interaction.options.getUser('user')
    const user = chosen ?? interaction.user
    const avatar = user.displayAvatarURL({ size: SIZE })
    const serverAvatar = this.serverAvatar(
      interaction,
      user.id,
      chosen ? interaction.options.getMember('user') : interaction.member,
    )

    const gallery = new MediaGalleryBuilder().addItems(
      new MediaGalleryItemBuilder().setURL(avatar),
    )
    const links = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel(await text(interaction, 'commands/avatar:open'))
        .setURL(avatar),
    )
    if (serverAvatar) {
      gallery.addItems(new MediaGalleryItemBuilder().setURL(serverAvatar))
      links.addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setLabel(await text(interaction, 'commands/avatar:openServer'))
          .setURL(serverAvatar),
      )
    }
    const container = new ContainerBuilder()
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `## ${escapeMarkdown(user.displayName)}`,
        ),
      )
      .addMediaGalleryComponents(gallery)
      .addActionRowComponents(links)
    return interaction.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    })
  }

  /** The avatar a member set for this server, when it differs from their own. */
  private serverAvatar(
    interaction: Command.ChatInputCommandInteraction,
    userId: string,
    member: ReturnType<
      Command.ChatInputCommandInteraction['options']['getMember']
    >,
  ): string | null {
    if (!member || interaction.guildId === null) return null
    if (member instanceof GuildMember)
      return member.avatarURL({ size: SIZE }) ?? null
    return member.avatar
      ? this.container.client.rest.cdn.guildMemberAvatar(
          interaction.guildId,
          userId,
          member.avatar,
          { size: SIZE },
        )
      : null
  }
}
