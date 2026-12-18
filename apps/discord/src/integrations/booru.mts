import { resolveKey } from '@sapphire/plugin-i18next'
import {
  ActionRowBuilder,
  ButtonBuilder,
  type ButtonBuilder as ButtonBuilderType,
  ButtonStyle,
  ContainerBuilder,
  type Interaction,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  TextDisplayBuilder,
} from 'discord.js'
import { buttonIcon, icon } from '../emojis/icon.mjs'
import { fetchJson, userAgentWith } from '../utils/http.mjs'

/** One adapter per booru normalizing APIs to a shared post shape. */
export interface BooruPost {
  imageUrl: string
  pageUrl: string
  author?: { name: string; url?: string }
  /** Preformatted stats: upvotes, downvotes and favorites, each behind its icon. */
  stats?: string
}

export interface BooruSite {
  footer: string
  search: (query: string) => Promise<BooruPost[]>
  autocomplete: (term: string) => Promise<string[]>
}

export const BOORU_CUSTOM_ID_PREFIX = 'booru:'
export const BOORU_QUERY_MAX_LENGTH = 75

/** The fields the bot reads from a post in e926's `posts.json` array. */
interface E926Post {
  id: number
  files: { meta: { ext: string }; original: { url: string | null } }
  stats: { score: { up: number; down: number }; fav_count: number }
}

/** The site's API rules ask for an account to contact about the project. */
const E926_REQUEST = { userAgent: userAgentWith('@dougley') }

/** e926 rejects a tag search shorter than this. */
const E926_AUTOCOMPLETE_MIN_LENGTH = 3

// e926 is the mirror of e621 that serves safe-rated posts only. The bot
// searches no site that returns adult content.
const e926: BooruSite = {
  footer: 'e926.net',
  async search(query) {
    const params = new URLSearchParams({ limit: '50', tags: query })
    const posts = await fetchJson<E926Post[]>(
      `https://e926.net/posts.json?${params}`,
      E926_REQUEST,
    )
    return posts
      .filter(
        (post) =>
          post.files.original.url !== null &&
          // Media gallery renders images only.
          ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(post.files.meta.ext),
      )
      .map((post) => ({
        imageUrl: post.files.original.url as string,
        pageUrl: `https://e926.net/posts/${post.id}`,
        stats: `${icon('upvote')} ${post.stats.score.up} · ${icon('downvote')} ${Math.abs(post.stats.score.down)} · ${icon('favorite')} ${post.stats.fav_count}`,
      }))
  },
  async autocomplete(term) {
    if (term.length < E926_AUTOCOMPLETE_MIN_LENGTH) return []
    const params = new URLSearchParams({
      'search[name_matches]': term,
      expiry: '7',
    })
    const tags = await fetchJson<{ name: string }[]>(
      `https://e926.net/tags/autocomplete.json?${params}`,
      E926_REQUEST,
    )
    return tags.map((tag) => tag.name)
  },
}

export const booruSites = { e926 } as const

export type BooruSiteName = keyof typeof booruSites

export function isBooruSiteName(value: string): value is BooruSiteName {
  return value in booruSites
}

export async function buildBooruPage(
  interaction: Interaction,
  site: BooruSiteName,
  query: string,
  posts: BooruPost[],
  position: number,
) {
  const page = Math.min(Math.max(position, 0), posts.length - 1)
  const post = posts[page]

  const container = new ContainerBuilder()
  if (post.author) {
    container.addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        post.author.url
          ? `## [${post.author.name}](${post.author.url})`
          : `## ${post.author.name}`,
      ),
    )
  }
  container
    .addMediaGalleryComponents(
      new MediaGalleryBuilder().addItems(
        new MediaGalleryItemBuilder().setURL(post.imageUrl),
      ),
    )
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        `-# ${[
          post.stats,
          `${page + 1}/${posts.length}`,
          booruSites[site].footer,
        ]
          .filter(Boolean)
          .join(' · ')}`,
      ),
    )
    .addActionRowComponents(
      new ActionRowBuilder<ButtonBuilderType>().addComponents(
        new ButtonBuilder()
          .setCustomId(`${BOORU_CUSTOM_ID_PREFIX}${site}:${page - 1}:${query}`)
          .setStyle(ButtonStyle.Secondary)
          .setEmoji(buttonIcon('previous'))
          .setDisabled(page === 0),
        new ButtonBuilder()
          .setCustomId(`${BOORU_CUSTOM_ID_PREFIX}${site}:${page + 1}:${query}`)
          .setStyle(ButtonStyle.Secondary)
          .setEmoji(buttonIcon('next'))
          .setDisabled(page === posts.length - 1),
        new ButtonBuilder()
          .setCustomId(`${BOORU_CUSTOM_ID_PREFIX}${site}:rnd:${query}`)
          .setStyle(ButtonStyle.Secondary)
          .setEmoji(buttonIcon('random')),
        new ButtonBuilder()
          .setCustomId('close')
          .setStyle(ButtonStyle.Secondary)
          .setEmoji(buttonIcon('close')),
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setLabel(
            (await resolveKey(interaction, 'commands/fun:open')) as string,
          )
          .setURL(post.pageUrl),
      ),
    )

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as const,
    allowedMentions: { parse: [] },
  }
}
