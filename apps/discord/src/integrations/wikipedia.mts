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
import { fetchJson } from '../utils/http.mjs'
import { footnote } from '../utils/layout.mjs'
import { clip, languageOf } from '../utils/markdown.mjs'
import { text } from '../utils/replies.mjs'

const MAX_EXTRACT_LENGTH = 1_500

export interface WikipediaSummary {
  title: string
  description?: string
  extract: string
  thumbnail?: { source: string }
  content_urls: { desktop: { page: string } }
}

/** Wikipedia has an edition per language; Discord locales carry a region too. */
function host(locale: string): string {
  return `https://${languageOf(locale)}.wikipedia.org`
}

/** Article titles matching `query`, best match first. */
export async function searchTitles(
  query: string,
  locale: string,
  limit: number,
): Promise<string[]> {
  const url = new URL(`${host(locale)}/w/api.php`)
  url.searchParams.set('action', 'opensearch')
  url.searchParams.set('search', query)
  url.searchParams.set('limit', String(limit))
  url.searchParams.set('namespace', '0')
  url.searchParams.set('format', 'json')
  const [, titles] = await fetchJson<[string, string[]]>(url.href)
  return titles
}

export async function fetchSummary(
  title: string,
  locale: string,
): Promise<WikipediaSummary> {
  return fetchJson<WikipediaSummary>(
    `${host(locale)}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`,
  )
}

export async function buildWikipediaMessage(
  interaction: Interaction,
  summary: WikipediaSummary,
) {
  const page = summary.content_urls.desktop.page
  const body = [
    new TextDisplayBuilder().setContent(
      [
        `## [${summary.title}](${page})`,
        ...(summary.description ? [`-# ${summary.description}`] : []),
      ].join('\n'),
    ),
    new TextDisplayBuilder().setContent(
      clip(summary.extract, MAX_EXTRACT_LENGTH),
    ),
  ]
  const container = new ContainerBuilder()
  if (summary.thumbnail) {
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(...body)
        .setThumbnailAccessory(
          new ThumbnailBuilder().setURL(summary.thumbnail.source),
        ),
    )
  } else container.addTextDisplayComponents(...body)
  container
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        footnote(
          await text(interaction, 'commands/fun:poweredBy', {
            service: 'Wikipedia',
          }),
        ),
      ),
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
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
