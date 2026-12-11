import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emojiName, ICONS } from '../src/emojis/catalog.mjs'
import {
  type AppEmoji,
  AppEmojis,
  type EmojiStore,
} from '../src/emojis/service.mjs'

const icons = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'emojis',
  'icons',
)
const tablerNames = [
  ...new Set(Object.values(ICONS).map((icon) => icon.tabler)),
].sort()

describe('application emojis', () => {
  const MINUTE = 60_000
  afterEach(() => {
    vi.useRealTimers()
  })

  function setup(existing: AppEmoji[] = []) {
    const emojis = [...existing]
    const store = {
      list: vi.fn(async () => [...emojis]),
      create: vi.fn(async (name: string) => {
        const emoji = { id: String(1000 + emojis.length), name }
        emojis.push(emoji)
        return emoji
      }),
    } satisfies EmojiStore
    return { emojis, store, service: new AppEmojis(store) }
  }

  it('uses the Unicode fallback until the application has the emoji', async () => {
    const { service, emojis } = setup()
    expect(service.text('refresh')).toBe('🔄')
    expect(service.button('refresh')).toEqual({ name: '🔄' })

    emojis.push({ id: '42', name: 'wb_refresh' })
    await service.refresh()
    expect(service.text('refresh')).toBe('<:wb_refresh:42>')
    expect(service.button('refresh')).toEqual({ id: '42', name: 'wb_refresh' })
  })

  it('uploads only the icons the application is missing', async () => {
    const { service, store } = setup([
      { id: '42', name: 'wb_refresh' },
      { id: '43', name: 'party' },
    ])
    const result = await service.sync()

    expect(result).toEqual({
      present: 1,
      created: tablerNames.length - 1,
      failures: [],
    })
    expect(store.create).not.toHaveBeenCalledWith(
      'wb_refresh',
      expect.anything(),
    )
    expect(store.create).toHaveBeenCalledWith(
      'wb_chevron_left',
      await readFile(join(icons, 'chevron-left.png')),
    )
    expect(service.text('refresh')).toBe('<:wb_refresh:42>')
    expect(service.text('previous')).toMatch(/^<:wb_chevron_left:\d+>$/)

    expect(await service.sync()).toMatchObject({ created: 0 })
  })

  it('reports an upload Discord refused and keeps that icon on its fallback', async () => {
    const { service, store } = setup()
    store.create.mockImplementationOnce(async () => {
      throw new Error('Maximum number of emojis reached')
    })
    const result = await service.sync()

    expect(result.failures).toHaveLength(1)
    expect(result.created).toBe(tablerNames.length - 1)
    const failed = Object.entries(ICONS).find(
      ([, icon]) => emojiName(icon.tabler) === result.failures[0].name,
    )!
    expect(service.text(failed[0] as keyof typeof ICONS)).toBe(
      failed[1].fallback,
    )
  })

  it('asks Discord again for a missing emoji, at most every five minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { service, store, emojis } = setup()
    await service.refresh()
    expect(store.list).toHaveBeenCalledTimes(1)

    service.text('refresh')
    expect(store.list).toHaveBeenCalledTimes(1)

    // Another worker uploads the emoji in the meantime.
    emojis.push({ id: '42', name: 'wb_refresh' })
    vi.advanceTimersByTime(5 * MINUTE)
    expect(service.text('refresh')).toBe('🔄')
    await vi.waitFor(() =>
      expect(service.text('refresh')).toBe('<:wb_refresh:42>'),
    )
    expect(store.list).toHaveBeenCalledTimes(2)
  })
})
