import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { EMOJI_PREFIX, emojiName, ICONS, type IconName } from './catalog.mjs'

export interface AppEmoji {
  id: string
  name: string
}

/** The application's own emojis, which work wherever its replies do. */
export interface EmojiStore {
  list(): Promise<AppEmoji[]>
  create(name: string, image: Buffer): Promise<AppEmoji>
}

/** What a button takes for its emoji. */
export type ButtonIcon = { id: string; name: string } | { name: string }

export interface EmojiSyncResult {
  /** Icons the application already had. */
  present: number
  created: number
  failures: { name: string; error: unknown }[]
}

const ICON_DIRECTORY = join(dirname(fileURLToPath(import.meta.url)), 'icons')
/** How often a worker that is missing an icon asks Discord again. */
const REFRESH_INTERVAL_MS = 5 * 60_000

/**
 * Resolves an icon to the application emoji that draws it. An icon the
 * application does not have yet resolves to its Unicode fallback, so a reply
 * never waits on, or fails for, an emoji.
 */
export class AppEmojis {
  private ids = new Map<string, string>()
  private refreshedAt = Number.NEGATIVE_INFINITY

  public constructor(private readonly store: EmojiStore) {}

  /** The icon as message text: `<:wb_refresh:123>`, or the fallback. */
  public text(icon: IconName): string {
    const name = emojiName(ICONS[icon].tabler)
    const id = this.resolve(name)
    return id ? `<:${name}:${id}>` : ICONS[icon].fallback
  }

  /** The icon for `ButtonBuilder.setEmoji`. */
  public button(icon: IconName): ButtonIcon {
    const name = emojiName(ICONS[icon].tabler)
    const id = this.resolve(name)
    return id ? { id, name } : { name: ICONS[icon].fallback }
  }

  /** Load the ids of the emojis the application has. */
  public async refresh(): Promise<void> {
    this.refreshedAt = Date.now()
    this.ids = new Map(
      (await this.store.list())
        .filter((emoji) => emoji.name.startsWith(EMOJI_PREFIX))
        .map((emoji) => [emoji.name, emoji.id]),
    )
  }

  /**
   * Upload the icons the application is missing. Emojis it already has are
   * left alone, also when their picture differs from the current icon.
   */
  public async sync(signal?: AbortSignal): Promise<EmojiSyncResult> {
    await this.refresh()
    const result: EmojiSyncResult = { present: 0, created: 0, failures: [] }
    const icons = new Set(Object.values(ICONS).map((icon) => icon.tabler))
    for (const tabler of icons) {
      const name = emojiName(tabler)
      if (this.ids.has(name)) {
        result.present += 1
        continue
      }
      if (signal?.aborted) break
      try {
        const created = await this.store.create(
          name,
          await readFile(join(ICON_DIRECTORY, `${tabler}.png`)),
        )
        this.ids.set(created.name, created.id)
        result.created += 1
      } catch (error) {
        result.failures.push({ name, error })
      }
    }
    return result
  }

  private resolve(name: string): string | undefined {
    const id = this.ids.get(name)
    // Only one worker uploads. The others, and this one before it has asked,
    // pick the emojis up here, in the background.
    if (!id && Date.now() - this.refreshedAt >= REFRESH_INTERVAL_MS)
      void this.refresh().catch(() => undefined)
    return id
  }
}
