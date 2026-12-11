import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { languageFor } from '../src/runtime/client.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const srcDir = join(here, '..', 'src')
const enUsDir = join(srcDir, 'languages', 'en-US')

type LangMap = Map<string, unknown>

async function loadEnUs(): Promise<LangMap> {
  const entries = await readdir(enUsDir, {
    recursive: true,
    withFileTypes: true,
  })
  const out: LangMap = new Map()
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    const full = join(entry.parentPath, entry.name)
    const rel = full.slice(enUsDir.length + 1, -'.json'.length)
    const parsed: unknown = JSON.parse(await readFile(full, 'utf8'))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [key, value] of Object.entries(parsed)) {
        out.set(`${rel}:${key}`, value)
      }
    } else {
      out.set(rel, parsed)
    }
  }
  return out
}

async function staticResolveKeys(): Promise<string[]> {
  const files: string[] = []
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) await walk(full)
      else if (entry.isFile() && entry.name.endsWith('.mts')) files.push(full)
    }
  }
  await walk(srcDir)
  const keys = new Set<string>()
  const pattern = /['"](commands\/[^'"]+|system\/[^'"]+):([^'"]+)['"]/g
  for (const file of files) {
    const text = await readFile(file, 'utf8')
    for (const match of text.matchAll(pattern)) {
      const full = `${match[1]}:${match[2]}`
      if (full.includes('${')) continue
      keys.add(full)
    }
  }
  return [...keys].sort()
}

describe('locale drift (en-US source of truth)', () => {
  it('resolves every static resolveKey key used in src', async () => {
    const lang = await loadEnUs()
    const keys = await staticResolveKeys()
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) {
      expect(lang.has(key), `${key} should exist in en-US`).toBe(true)
    }
  })
})

describe('language selection', () => {
  const languages = new Set(['en-US', 'nl', 'de', 'fr'])
  const guild = { preferredLocale: 'fr' } as NonNullable<
    Parameters<typeof languageFor>[0]['guild']
  >

  it.each([
    [
      'user locale',
      { interactionLocale: 'nl', interactionGuildLocale: 'de', guild },
      'nl',
    ],
    ['interaction guild locale', { interactionGuildLocale: 'de', guild }, 'de'],
    ['guild preference', { guild }, 'fr'],
    ['no locale', {}, 'en-US'],
    [
      'unsupported user locale',
      { interactionLocale: 'es-ES', interactionGuildLocale: 'de', guild },
      'en-US',
    ],
    ['unsupported guild locale', { interactionGuildLocale: 'es-ES' }, 'en-US'],
  ] as const)('selects %s', (_name, context, expected) => {
    expect(languageFor(context, languages)).toBe(expected)
  })
})
