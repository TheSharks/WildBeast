import { ApplyOptions } from '@sapphire/decorators'
import { InteractionHandlerTypes } from '@sapphire/framework'
import { type ButtonInteraction, MessageFlags } from 'discord.js'
import {
  buildXkcdMessage,
  fetchComic,
  fetchRandomComic,
  XKCD_CUSTOM_ID_PREFIX,
} from '../integrations/xkcd.mjs'
import {
  GatedCommandInteractionHandler,
  type GatedCommandInteractionHandlerOptions,
} from '../structures/interactionHandler.mjs'
import { editReplyTryAgain, text } from '../utils/replies.mjs'

type XkcdTarget = number | 'random'

/** Stateless /xkcd paging; the custom id names the comic to fetch. */
@ApplyOptions<GatedCommandInteractionHandlerOptions>({
  interactionHandlerType: InteractionHandlerTypes.Button,
  command: 'xkcd',
})
export class XkcdPagesHandler extends GatedCommandInteractionHandler {
  public override parse(interaction: ButtonInteraction) {
    if (!interaction.customId.startsWith(XKCD_CUSTOM_ID_PREFIX))
      return this.none()
    const target = interaction.customId.slice(XKCD_CUSTOM_ID_PREFIX.length)
    if (target === 'rnd') return this.some<XkcdTarget>('random')
    const number = Number(target)
    return Number.isInteger(number) && number >= 1
      ? this.some<XkcdTarget>(number)
      : this.none()
  }

  protected override async execute(
    interaction: ButtonInteraction,
    target: XkcdTarget,
  ) {
    await interaction.deferUpdate()
    try {
      const comic =
        target === 'random'
          ? await fetchRandomComic()
          : await fetchComic(target)
      if (!comic) {
        if (target === 'random') return editReplyTryAgain(interaction)
        // Past the newest comic: say so without replacing the one on screen.
        return interaction.followUp({
          content: await text(interaction, 'commands/xkcd:notFound', {
            number: target,
          }),
          flags: MessageFlags.Ephemeral,
        })
      }
      return interaction.editReply(await buildXkcdMessage(interaction, comic))
    } catch {
      return editReplyTryAgain(interaction)
    }
  }
}
