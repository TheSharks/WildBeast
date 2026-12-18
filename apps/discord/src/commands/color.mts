import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder } from '@sapphire/plugin-i18next'
import {
  AttachmentBuilder,
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from 'discord.js'
import {
  parseColor,
  randomColor,
  swatch,
  toHex,
  toHsl,
  toInteger,
} from '../integrations/color.mjs'
import { AppCommand } from '../structures/command.mjs'
import { field } from '../utils/layout.mjs'
import { commandKeys } from '../utils/localization.mjs'
import { text } from '../utils/replies.mjs'

const SWATCH_FILE = 'color.png'

export class ColorCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(builder, ...commandKeys('color')).addStringOption(
        (option) =>
          applyLocalizedBuilder(
            option,
            ...commandKeys('colorOptionColor'),
          ).setMaxLength(32),
      )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    const input = interaction.options.getString('color')
    const color = input === null ? randomColor() : parseColor(input)
    if (!color) {
      return interaction.reply({
        content: await text(interaction, 'commands/color:invalid'),
        flags: MessageFlags.Ephemeral,
      })
    }
    const [hue, saturation, lightness] = toHsl(color)
    const container = new ContainerBuilder()
      .setAccentColor(toInteger(color))
      .addSectionComponents(
        new SectionBuilder()
          .addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
              [
                `## ${toHex(color)}`,
                `**RGB:** ${color.red}, ${color.green}, ${color.blue}`,
                `**HSL:** ${hue}°, ${saturation}%, ${lightness}%`,
                field(
                  await text(interaction, 'commands/color:decimal'),
                  toInteger(color),
                ),
              ].join('\n'),
            ),
          )
          .setThumbnailAccessory(
            new ThumbnailBuilder().setURL(`attachment://${SWATCH_FILE}`),
          ),
      )
    return interaction.reply({
      components: [container],
      files: [new AttachmentBuilder(swatch(color), { name: SWATCH_FILE })],
      flags: MessageFlags.IsComponentsV2,
    })
  }
}
