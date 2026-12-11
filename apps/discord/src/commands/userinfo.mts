import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import {
  ContainerBuilder,
  escapeMarkdown,
  GuildMember,
  MessageFlags,
  SectionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from 'discord.js'
import { icon } from '../emojis/icon.mjs'
import { AppCommand } from '../structures/command.mjs'
import { field, footnote } from '../utils/layout.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { text } from '../utils/replies.mjs'

const MAX_ROLES_SHOWN = 20

interface MemberDetails {
  joinedAt: number | null
  nickname: string | null
  roleIds: string[]
}

/**
 * Discord sends a full member only for guilds the bot is in. Where the
 * command runs from a user install, the member is the raw API object.
 */
function memberDetails(
  member: ReturnType<
    Command.ChatInputCommandInteraction['options']['getMember']
  >,
  guildId: string,
): MemberDetails | null {
  if (!member) return null
  if (member instanceof GuildMember) {
    return {
      joinedAt: member.joinedTimestamp,
      nickname: member.nickname,
      roleIds: member.roles.cache
        .filter((role) => role.id !== guildId)
        .sort((a, b) => b.position - a.position)
        .map((role) => role.id),
    }
  }
  return {
    joinedAt: member.joined_at ? Date.parse(member.joined_at) : null,
    nickname: member.nick ?? null,
    roleIds: member.roles.filter((id) => id !== guildId),
  }
}

// The date alone: with the relative time added, the row wraps on a phone.
const timestamp = (milliseconds: number) => {
  const seconds = Math.floor(milliseconds / 1_000)
  return `<t:${seconds}:D>`
}

export class UserInfoCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('userinfo')).addUserOption(
        (option) =>
          applyLocalizedBuilder(option, ...commandKeys('userinfoOptionUser')),
      )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const chosen = interaction.options.getUser('user')
    const user = chosen ?? interaction.user
    const member =
      interaction.guildId === null
        ? null
        : memberDetails(
            chosen ? interaction.options.getMember('user') : interaction.member,
            interaction.guildId,
          )
    const label = (key: string) => text(interaction, `commands/userinfo:${key}`)

    const heading = [
      `## ${escapeMarkdown(user.displayName)}`,
      `@${escapeMarkdown(user.username)}`,
    ]
    if (user.bot) heading.push(`-# ${icon('bot')} ${await label('bot')}`)
    const lines = [
      field(
        await label('created'),
        timestamp(user.createdTimestamp),
        'created',
      ),
    ]
    if (member?.joinedAt)
      lines.push(
        field(await label('joined'), timestamp(member.joinedAt), 'joined'),
      )
    if (member?.nickname)
      lines.push(
        field(
          await label('nickname'),
          escapeMarkdown(member.nickname),
          'nickname',
        ),
      )
    if (member && member.roleIds.length > 0) {
      const shown = member.roleIds
        .slice(0, MAX_ROLES_SHOWN)
        .map((id) => `<@&${id}>`)
      const hidden = member.roleIds.length - shown.length
      if (hidden > 0)
        shown.push(
          await text(interaction, 'commands/userinfo:rolesMore', {
            count: hidden,
          }),
        )
      lines.push(
        field(
          `${await label('roles')} (${member.roleIds.length})`,
          shown.join(' '),
          'roles',
        ),
      )
    }

    // Only the heading sits beside the avatar. The rows get the full width,
    // so a date or a role list wraps less on a phone.
    const container = new ContainerBuilder()
      .addSectionComponents(
        new SectionBuilder()
          .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(heading.join('\n')),
          )
          .setThumbnailAccessory(
            new ThumbnailBuilder().setURL(user.displayAvatarURL({ size: 256 })),
          ),
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(lines.join('\n')),
        // Tapping inline code copies it on mobile.
        new TextDisplayBuilder().setContent(
          footnote(`${await label('id')} \`${user.id}\``),
        ),
      )
    return interaction.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    })
  }
}
