import type { Command } from '@sapphire/framework'
import {
  ApplicationIntegrationType,
  InteractionContextType,
  SlashCommandBuilder,
} from 'discord.js'
import { describe, expect, it } from 'vitest'
import {
  aliasRegisteredCommands,
  installRegistrationDefaults,
  type RegistrationDefaults,
} from '../src/runtime/registration.mjs'

const { Guild, BotDM, PrivateChannel } = InteractionContextType
const { GuildInstall, UserInstall } = ApplicationIntegrationType

describe('installation defaults', () => {
  async function register(
    defaults: Partial<RegistrationDefaults>,
    define: (builder: SlashCommandBuilder) => unknown = () => undefined,
  ) {
    const command = {
      registerApplicationCommands(registry: Command.Registry) {
        registry.registerChatInputCommand((builder) => {
          builder.setName('probe').setDescription('probe')
          define(builder)
        })
      },
    }
    installRegistrationDefaults(command as never, async () => ({
      hints: [],
      devGuildId: null,
      integrationTypes: [GuildInstall, UserInstall],
      ...defaults,
    }))
    let built: SlashCommandBuilder | undefined
    await command.registerApplicationCommands({
      registerChatInputCommand(define: (builder: SlashCommandBuilder) => void) {
        built = new SlashCommandBuilder()
        define(built)
      },
    } as never)
    return built?.toJSON()
  }

  it('registers a command for every context the application has enabled', async () => {
    expect(await register({})).toMatchObject({
      integration_types: [GuildInstall, UserInstall],
      contexts: [Guild, BotDM, PrivateChannel],
    })
    expect(await register({ integrationTypes: [GuildInstall] })).toMatchObject({
      integration_types: [GuildInstall],
      contexts: [Guild, BotDM, PrivateChannel],
    })
  })

  it('keeps the contexts a command chose for itself', async () => {
    expect(
      await register({}, (builder) =>
        builder.setContexts(Guild).setIntegrationTypes(GuildInstall),
      ),
    ).toMatchObject({ integration_types: [GuildInstall], contexts: [Guild] })
  })

  it.each([
    ['in a development guild', { devGuildId: 1n }],
    ['when the enabled contexts are unknown', { integrationTypes: null }],
  ])('sends no contexts %s', async (_case, defaults) => {
    const definition = await register(defaults)
    expect(definition?.contexts).toBeUndefined()
    expect(definition?.integration_types).toBeUndefined()
  })
})

describe('commands on a worker that skips registration', () => {
  const piece = (chatInput: string[], contextMenu: string[] = []) =>
    ({
      applicationCommandRegistry: {
        chatInputCommands: new Set(chatInput),
        contextMenuCommands: new Set(contextMenu),
      },
    }) as unknown as Command

  it('finds a piece by every name it registers and by the ids Discord lists', () => {
    const tag = piece(['tag'], ['Save as tag'])
    const ping = piece(['ping'])
    const aliases = new Map<string, Command>()
    aliasRegisteredCommands(
      { values: () => [tag, ping].values(), aliases } as never,
      [
        { id: '10', name: 'tag' },
        { id: '11', name: 'Save as tag' },
        { id: '12', name: 'from-another-project' },
      ],
    )
    expect(aliases.get('10')).toBe(tag)
    expect(aliases.get('11')).toBe(tag)
    expect(aliases.get('Save as tag')).toBe(tag)
    // Not in Discord's list yet: found by name.
    expect(aliases.get('ping')).toBe(ping)
    expect(aliases.has('12')).toBe(false)
  })
})
