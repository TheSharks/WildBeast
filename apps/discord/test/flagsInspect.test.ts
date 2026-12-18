import { InMemoryProvider } from '@openfeature/server-sdk'
import { silentLogger } from '@thesharks/test-utils'
import { describe, expect, it } from 'vitest'
import { FeatureFlags } from '../src/features/flags.mjs'
import {
  type FlagInspection,
  formatFlagDetail,
  formatFlagList,
  inspectAllFlags,
  inspectableKeys,
  inspectFlag,
} from '../src/features/inspect.mjs'
import { flagKeys } from '../src/features/registry.mjs'
import { getLimit, limitKeys } from '../src/premium/limits.mjs'

const context = { targetingKey: '500', environment: 'test' }
const offline = new FeatureFlags()

function inspection(overrides: Partial<FlagInspection> = {}): FlagInspection {
  return {
    key: 'features.commands.tag',
    kind: 'gate',
    owner: 'discord',
    description: 'Whether /tag may run',
    value: 'enabled',
    source: 'default',
    expired: false,
    defaultValue: 'enabled',
    ...overrides,
  }
}

describe('flag inspection', () => {
  it('returns undefined for unknown keys', async () => {
    expect(
      await inspectFlag(offline, 'limits.not.a.flag', context),
    ).toBeUndefined()
    expect(
      await inspectFlag(offline, 'features.commands.nope', context),
    ).toBeUndefined()
  })

  it('evaluates gates and limits from in-code defaults when no provider is active', async () => {
    expect(
      await inspectFlag(offline, 'features.commands.tag', context),
    ).toMatchObject({
      kind: 'gate',
      value: 'enabled',
      source: 'default',
      defaultValue: 'enabled',
    })
    expect(
      await inspectFlag(offline, 'limits.tags.maxPerGuild', context),
    ).toMatchObject({
      kind: 'limit',
      value: String(getLimit('tags.maxPerGuild', 'free')),
    })
    const premium = await inspectFlag(offline, 'limits.tags.maxPerGuild', {
      ...context,
      tier: 'premium',
    })
    expect(premium?.value).toBe(String(getLimit('tags.maxPerGuild', 'premium')))
    const enforced = await inspectFlag(offline, 'limits.tags.maxPerGuild', {
      ...context,
      tier: 'premium',
      tierEnforced: 'free',
    })
    expect(enforced?.value).toBe(String(getLimit('tags.maxPerGuild', 'free')))
  })

  it('reflects provider overrides with their source', async () => {
    const flags = new FeatureFlags({
      logger: silentLogger,
      provider: new InMemoryProvider({
        'features.commands.tag': {
          disabled: false,
          defaultVariant: 'off',
          variants: { off: false },
        },
      }),
    })
    await flags.open()
    expect(
      await inspectFlag(flags, 'features.commands.tag', context),
    ).toMatchObject({
      value: 'disabled',
      source: 'provider',
    })
    await flags.close()
  })
})

it('splits a long flag list into chunks that fit a Discord message', () => {
  const many = Array.from({ length: 200 }, (_, index) =>
    inspection({ key: `features.commands.fixture${index}` }),
  )
  const chunks = formatFlagList(many)
  expect(chunks.length).toBeGreaterThan(1)
  for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(1_900)
})
