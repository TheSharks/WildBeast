import { ApplyOptions } from '@sapphire/decorators'
import type { Command } from '@sapphire/framework'
import { CommandOptionsRunTypeEnum } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import {
  ContainerBuilder,
  escapeMarkdown,
  InteractionContextType,
  MessageFlags,
  SnowflakeUtil,
  TextDisplayBuilder,
} from 'discord.js'
import { AppCommand } from '../structures/command.mjs'
import { field, footnote } from '../utils/layout.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { text } from '../utils/replies.mjs'

// The role arrives with the interaction, so this also works in a guild the
// bot is not in.
@ApplyOptions<Command.Options>({
  runIn: [CommandOptionsRunTypeEnum.GuildAny],
})
export class RoleInfoCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('roleinfo'))
        .setContexts(InteractionContextType.Guild)
        .addRoleOption((option) =>
          applyLocalizedBuilder(
            option,
            ...commandKeys('roleinfoOptionRole'),
          ).setRequired(true),
        )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const role = interaction.options.getRole('role', true)
    const label = (key: string) => text(interaction, `commands/roleinfo:${key}`)
    const yesNo = async (value: boolean) =>
      text(interaction, value ? 'commands/common:yes' : 'commands/common:no')
    const created = Math.floor(SnowflakeUtil.timestampFrom(role.id) / 1_000)
    const color = `#${role.color.toString(16).padStart(6, '0')}`

    const lines = [
      `## ${escapeMarkdown(role.name)}`,
      field(
        await label('color'),
        role.color === 0 ? await label('noColor') : color,
        'color',
      ),
      field(await label('created'), `<t:${created}:D>`, 'created'),
      field(await label('position'), role.position, 'position'),
      field(await label('hoisted'), await yesNo(role.hoist), 'hoisted'),
      field(
        await label('mentionable'),
        await yesNo(role.mentionable),
        'mentionable',
      ),
      field(await label('managed'), await yesNo(role.managed), 'managed'),
    ]
    const container = new ContainerBuilder().addTextDisplayComponents(
      new TextDisplayBuilder().setContent(lines.join('\n')),
      // Tapping inline code copies it on mobile.
      new TextDisplayBuilder().setContent(
        footnote(`${await label('id')} \`${role.id}\``),
      ),
    )
    if (role.color !== 0) container.setAccentColor(role.color)
    return interaction.reply({
      components: [container],
      flags: MessageFlags.IsComponentsV2,
      allowedMentions: { parse: [] },
    })
  }
}
