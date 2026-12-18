import { EventEmitter } from 'node:events'
import { CommandStore, container, ListenerStore } from '@sapphire/framework'
import { SubcommandPluginEvents } from '@sapphire/plugin-subcommands'
import { captureMetrics, silentLogger } from '@thesharks/test-utils'
import { Collection, MessageFlags } from 'discord.js'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppServices } from '../src/runtime/services.mjs'
import { installFakeApp, loaderContext } from './helpers.mjs'

vi.mock('@sapphire/plugin-i18next', async () => {
  const actual = await vi.importActual('@sapphire/plugin-i18next')
  return {
    ...actual,
    resolveKey: vi.fn(
      async (_interaction: unknown, key: string, values?: unknown) =>
        values ? `${key} ${JSON.stringify(values)}` : key,
    ),
    applyLocalizedBuilder: (builder: unknown) => builder,
  }
})

const experimentMetrics = captureMetrics('delta')
afterAll(() => experimentMetrics.shutdown())
const { TagCommand } = await import('../src/commands/tag.mjs')
const { ChatInputCommandSuccessListener, ChatInputSubcommandSuccessListener } =
  await import('../src/listeners/metrics/commandExecuted.mjs')
const { ChatInputSubcommandErrorListener } = await import(
  '../src/listeners/reporting/commandErrors.mjs'
)

const fakeClient = Object.assign(new EventEmitter(), {
  options: {},
  guilds: { cache: new Collection() },
})
container.client = fakeClient as never
container.logger = silentLogger

const tag = {
  id: 1,
  guildId: 90001n,
  name: 'Hello',
  content: 'world',
  authorId: 90002n,
  commandId: null as bigint | null,
  commandDescription: null,
  promotedBy: null,
  promotedAt: null,
}

function fakeTagServices() {
  return {
    tags: {
      find: vi.fn(async () => tag),
      list: vi.fn(async () => [tag, { ...tag, name: 'promo', commandId: 5n }]),
      search: vi.fn(async () => ['Hello']),
      suggest: vi.fn(async () => 'Hello'),
      create: vi.fn(),
      edit: vi.fn(),
      remove: vi.fn(),
      promote: vi.fn(),
      demote: vi.fn(),
      intentsFor: vi.fn(async () => [{ id: 7, tagId: 1, name: 'hello' }]),
    },
    tagReconciler: {
      reconcileGuild: vi.fn(async () => ({ failures: [] })),
    },
  }
}

function interaction(options: {
  strings?: Record<string, string>
  subcommand?: string
}) {
  return {
    guildId: '90001',
    guild: null,
    user: { id: '90002', tag: 'user#0' },
    memberPermissions: { has: () => false },
    entitlements: new Map(),
    options: {
      getString: (name: string) => options.strings?.[name] ?? null,
      getUser: () => null,
      getSubcommand: () => options.subcommand ?? null,
      getSubcommandGroup: () => null,
      getFocused: () => 'hel',
    },
    replied: false,
    deferred: false,
    isChatInputCommand: () => true,
    isContextMenuCommand: () => false,
    isAutocomplete: () => false,
    inGuild: () => true,
    reply: vi.fn(async () => undefined),
    respond: vi.fn(async () => undefined),
  }
}

let services: ReturnType<typeof fakeTagServices>
let app: AppServices
let command: InstanceType<typeof TagCommand>

beforeEach(async () => {
  services = fakeTagServices()
  app = await installFakeApp({
    ...services,
    config: {
      premiumSkus: new Map([[123n, 'premium']]),
      premiumCatalog: new Map([['123', { tier: 'premium', scope: 'guild' }]]),
    },
  })
  command = new TagCommand(loaderContext('tag', new CommandStore()), {})
})

describe('replacement /tag command', () => {
  it.each(['success', 'error'] as const)(
    'records experiment %s and counts the run once through the real subcommand dispatcher and listeners',
    async (outcome) => {
      await experimentMetrics.collect()
      experimentMetrics.reset()
      const listenerContext = loaderContext<never>(
        'experimentCompletion',
        new ListenerStore(),
      )
      const success = new ChatInputSubcommandSuccessListener(
        listenerContext,
        {},
      )
      const error = new ChatInputSubcommandErrorListener(listenerContext, {})
      const reports: Promise<unknown>[] = []
      const onSuccess = success.run.bind(success)
      const onError = (...args: Parameters<typeof error.run>) => {
        reports.push(error.run(...args))
      }
      fakeClient.on(
        SubcommandPluginEvents.ChatInputSubcommandSuccess,
        onSuccess,
      )
      fakeClient.on(SubcommandPluginEvents.ChatInputSubcommandError, onError)
      const show = vi
        .spyOn(command, 'chatInputShow')
        .mockImplementation(async () => {
          await app.experiments.variant('experiments.tags.notFoundReply', {
            targetingKey: 'guild:90001',
          })
          if (outcome === 'error') throw new Error('mapped method failed')
        })
      try {
        // Sapphire catches mapped-method failures, so both dispatches resolve
        // and the framework reports success either way.
        const run = interaction({ subcommand: 'show' })
        await command.chatInputRun(run as never, {} as never)
        new ChatInputCommandSuccessListener(listenerContext, {}).run({
          interaction: run,
          command,
        } as never)
        await Promise.all(reports)
        expect(show).toHaveBeenCalledTimes(1)
        const metrics = (await experimentMetrics.collect()).flatMap((batch) =>
          batch.scopeMetrics.flatMap((scope) => scope.metrics),
        )
        const points = (name: string) =>
          metrics
            .filter((metric) => metric.descriptor.name === name)
            .flatMap((metric) => metric.dataPoints)
        expect(
          points('discord_commands_total').map((point) => point.value),
        ).toEqual(outcome === 'success' ? [1] : [])
        expect(points('discord_experiment_outcomes_total')).toEqual([
          expect.objectContaining({
            value: 1,
            attributes: {
              experiment: 'experiments.tags.notFoundReply',
              variant: 'suggestion',
              outcome,
              operation_kind: 'command',
              operation: 'tag.show',
            },
          }),
        ])
      } finally {
        fakeClient.off(
          SubcommandPluginEvents.ChatInputSubcommandSuccess,
          onSuccess,
        )
        fakeClient.off(SubcommandPluginEvents.ChatInputSubcommandError, onError)
        show.mockRestore()
      }
    },
  )

  it('routes autocomplete through the shared gate and the guild-scoped search', async () => {
    const auto = interaction({ subcommand: 'demote' })
    await command.autocompleteRun(auto as never)
    expect(services.tags.search).toHaveBeenCalledWith(90001n, 'hel', true)
    expect(auto.respond).toHaveBeenCalledWith([
      { name: 'Hello', value: 'Hello' },
    ])

    vi.spyOn(app.flags, 'enabled').mockResolvedValueOnce(false)
    const gated = interaction({})
    await command.autocompleteRun(gated as never)
    expect(gated.respond).toHaveBeenCalledWith([])
    expect(services.tags.search).toHaveBeenCalledTimes(1)
  })

  it('answers instead of timing out while the runtime is draining', async () => {
    app.work.close()
    const stopping = interaction({
      strings: { name: 'Hello' },
      subcommand: 'show',
    })
    await command.chatInputRun(stopping as never, {} as never)
    expect(stopping.reply).toHaveBeenCalledWith({
      content: 'system/errors:feature_unavailable',
      flags: MessageFlags.Ephemeral,
    })
    expect(services.tags.find).not.toHaveBeenCalled()
    const auto = interaction({})
    await command.autocompleteRun(auto as never)
    expect(auto.respond).toHaveBeenCalledWith([])
  })
})
