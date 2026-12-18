import { ApplyOptions } from '@sapphire/decorators'
import type { Command } from '@sapphire/framework'
import { CommandOptionsRunTypeEnum } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import {
  ApplicationIntegrationType,
  ContainerBuilder,
  escapeMarkdown,
  InteractionContextType,
  MessageFlags,
  type RESTGetAPIGuildResult,
  Routes,
  SectionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from 'discord.js'
import { AppCommand } from '../structures/command.mjs'
import { field, footnote } from '../utils/layout.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { text } from '../utils/replies.mjs'

// Channel, role and emoji counts come from the gateway cache, which only
// holds guilds the bot is in.
@ApplyOptions<Command.Options>({
  runIn: [CommandOptionsRunTypeEnum.GuildAny],
})
export class ServerInfoCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('serverinfo'))
        .setContexts(InteractionContextType.Guild)
        .setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const { guild } = interaction
    if (!guild) {
      return interaction.reply({
        content: await text(interaction, 'commands/serverinfo:unavailable'),
        flags: MessageFlags.Ephemeral,
      })
    }
    await interaction.deferReply()
    // The cached member count only moves with the members intent, which the
    // bot does not ask for. Discord's own estimate is current.
    const members = await interaction.client.rest
      .get(Routes.guild(guild.id), {
        query: new URLSearchParams({ with_counts: 'true' }),
      })
      .then(
        (data) => (data as RESTGetAPIGuildResult).approximate_member_count,
        () => undefined,
      )
    const label = (key: string) =>
      text(interaction, `commands/serverinfo:${key}`)
    const created = Math.floor(guild.createdTimestamp / 1_000)

    const count = (value: number) => value.toLocaleString(interaction.locale)
    const lines = [
      field(await label('owner'), `<@${guild.ownerId}>`, 'owner'),
      field(await label('created'), `<t:${created}:D>`, 'created'),
      field(
        await label('members'),
        count(members ?? guild.memberCount),
        'members',
      ),
      field(
        await label('channels'),
        count(guild.channels.cache.size),
        'channels',
      ),
      // Everyone holds the @everyone role; it is not one a server made.
      field(await label('roles'), count(guild.roles.cache.size - 1), 'roles'),
      field(await label('emojis'), count(guild.emojis.cache.size), 'emojis'),
      field(
        await label('boosts'),
        await text(interaction, 'commands/serverinfo:boostsValue', {
          count: guild.premiumSubscriptionCount ?? 0,
          tier: guild.premiumTier,
        }),
        'boosts',
      ),
    ]
    const heading = [`## ${escapeMarkdown(guild.name)}`]
    if (guild.description) heading.push(guild.description)
    const body = [
      new TextDisplayBuilder().setContent(heading.join('\n')),
      new TextDisplayBuilder().setContent(lines.join('\n')),
      // Tapping inline code copies it on mobile.
      new TextDisplayBuilder().setContent(
        footnote(`${await label('id')} \`${guild.id}\``),
      ),
    ]

    const container = new ContainerBuilder()
    const iconUrl = guild.iconURL({ size: 256 })
    if (iconUrl) {
      container.addSectionComponents(
        new SectionBuilder()
          .addTextDisplayComponents(...body)
          .setThumbnailAccessory(new ThumbnailBuilder().setURL(iconUrl)),
      )
    } else container.addTextDisplayComponents(...body)
    return interaction.editReply({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    })
  }
}
