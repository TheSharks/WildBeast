import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  type Interaction,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  TextDisplayBuilder,
} from 'discord.js'
import { buttonIcon } from '../emojis/icon.mjs'
import { fetchJsonIfFound } from '../utils/http.mjs'
import { clip } from '../utils/markdown.mjs'
import { text } from '../utils/replies.mjs'

/** Stateless paging: the custom id carries the comic to show. */
export const XKCD_CUSTOM_ID_PREFIX = 'xkcd:'

export interface XkcdComic {
  num: number
  title: string
  alt: string
  img: string
}

/**
 * A comic by number, or the latest one. Undefined when it does not exist,
 * which includes comic 404.
 */
export async function fetchComic(
  number?: number,
): Promise<XkcdComic | undefined> {
  return fetchJsonIfFound<XkcdComic>(
    number === undefined
      ? 'https://xkcd.com/info.0.json'
      : `https://xkcd.com/${number}/info.0.json`,
  )
}

export async function fetchRandomComic(): Promise<XkcdComic | undefined> {
  const latest = await fetchComic()
  if (!latest) return undefined
  // One retry steps around comic 404.
  for (let attempt = 0; attempt < 2; attempt++) {
    const comic = await fetchComic(1 + Math.floor(Math.random() * latest.num))
    if (comic) return comic
  }
  return latest
}

export async function buildXkcdMessage(
  interaction: Interaction,
  comic: XkcdComic,
) {
  const page = `https://xkcd.com/${comic.num}/`
  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `## [#${comic.num}: ${comic.title}](${page})`,
      ),
    )
    .addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder()
          .setURL(comic.img)
          .setDescription(clip(comic.alt, 1_024)),
      ),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(`-# ${clip(comic.alt, 1_000)}`),
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId(`${XKCD_CUSTOM_ID_PREFIX}${comic.num - 1}`)
          .setStyle(ButtonStyle.Secondary)
          .setEmoji(buttonIcon('previous'))
          .setDisabled(comic.num <= 1),
        new ButtonBuilder()
          .setCustomId(`${XKCD_CUSTOM_ID_PREFIX}${comic.num + 1}`)
          .setStyle(ButtonStyle.Secondary)
          .setEmoji(buttonIcon('next')),
        new ButtonBuilder()
          .setCustomId(`${XKCD_CUSTOM_ID_PREFIX}rnd`)
          .setStyle(ButtonStyle.Secondary)
          .setEmoji(buttonIcon('random')),
        new ButtonBuilder()
          .setCustomId('close')
          .setStyle(ButtonStyle.Secondary)
          .setEmoji(buttonIcon('close')),
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setLabel(await text(interaction, 'commands/fun:open'))
          .setURL(page),
      ),
    )
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as const,
    allowedMentions: { parse: [] },
  }
}
