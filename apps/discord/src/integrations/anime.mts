import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  type Interaction,
  MessageFlags,
  SectionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
} from 'discord.js'
import { postJson } from '../utils/http.mjs'
import { field, footnote } from '../utils/layout.mjs'
import { clip } from '../utils/markdown.mjs'
import { text } from '../utils/replies.mjs'

const MAX_DESCRIPTION_LENGTH = 700

export interface Anime {
  title: { romaji: string | null; english: string | null }
  format: string | null
  episodes: number | null
  status: string | null
  averageScore: number | null
  seasonYear: number | null
  genres: string[]
  siteUrl: string
  coverImage: { large: string | null; color: string | null }
  description: string | null
}

const QUERY = `query ($search: String) {
  Page(perPage: 1) {
    media(search: $search, type: ANIME, isAdult: false) {
      title { romaji english }
      format
      episodes
      status
      averageScore
      seasonYear
      genres
      siteUrl
      coverImage { large color }
      description(asHtml: false)
    }
  }
}`

/** The best AniList match for `search`; adult titles are never returned. */
export async function findAnime(search: string): Promise<Anime | undefined> {
  const { data } = await postJson<{ data: { Page: { media: Anime[] } } }>(
    'https://graphql.anilist.co',
    { query: QUERY, variables: { search } },
  )
  return data.Page.media[0]
}

/** AniList enum values read `NOT_YET_RELEASED`; show `Not yet released`. */
function readable(value: string): string {
  // Formats such as TV and OVA are already names.
  if (value.length <= 3) return value
  const words = value.toLowerCase().replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Descriptions carry a little HTML; Discord renders Markdown. */
function plain(description: string): string {
  return description
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?i>/gi, '*')
    .replace(/<\/?b>/gi, '**')
    .replace(/<[^>]+>/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export async function buildAnimeMessage(
  interaction: Interaction,
  anime: Anime,
) {
  const label = (key: string) => text(interaction, `commands/anime:${key}`)
  const title = anime.title.english ?? anime.title.romaji ?? '?'
  const heading = [`## [${title}](${anime.siteUrl})`]
  if (anime.title.romaji && anime.title.romaji !== title)
    heading.push(`-# ${anime.title.romaji}`)

  const facts: string[] = []
  if (anime.format) facts.push(readable(anime.format))
  if (anime.seasonYear) facts.push(String(anime.seasonYear))
  if (anime.status) facts.push(readable(anime.status))
  const lines = [facts.join(' · ')]
  if (anime.episodes) lines.push(field(await label('episodes'), anime.episodes))
  if (anime.averageScore)
    lines.push(field(await label('score'), `${anime.averageScore}%`))
  if (anime.genres.length > 0)
    lines.push(field(await label('genres'), anime.genres.join(', ')))

  const body = [
    new TextDisplayBuilder().setContent(heading.join('\n')),
    new TextDisplayBuilder().setContent(lines.filter(Boolean).join('\n')),
  ]
  const container = new ContainerBuilder()
  if (anime.coverImage.color)
    container.setAccentColor(
      Number.parseInt(anime.coverImage.color.slice(1), 16),
    )
  if (anime.coverImage.large) {
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(...body)
        .setThumbnailAccessory(
          new ThumbnailBuilder().setURL(anime.coverImage.large),
        ),
    )
  } else container.addTextDisplayComponents(...body)
  if (anime.description) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        clip(plain(anime.description), MAX_DESCRIPTION_LENGTH),
      ),
    )
  }
  container
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        footnote(
          await text(interaction, 'commands/fun:poweredBy', {
            service: 'AniList',
          }),
        ),
      ),
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setLabel(await text(interaction, 'commands/fun:open'))
          .setURL(anime.siteUrl),
      ),
    )
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as const,
    allowedMentions: { parse: [] },
  }
}
