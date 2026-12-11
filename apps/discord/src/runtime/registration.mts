import type { ApplicationCommandRegistry, Command } from '@sapphire/framework'
import {
  ApplicationIntegrationType,
  type Client,
  ContextMenuCommandBuilder,
  InteractionContextType,
  SlashCommandBuilder,
} from 'discord.js'

export interface RegistrationDefaults {
  hints: readonly string[]
  /** Dev guild registration makes iterations show up instantly. */
  devGuildId: bigint | null
  /**
   * Installation contexts the application supports. Null when unknown: the
   * command then keeps whatever Discord has for it.
   */
  integrationTypes: readonly ApplicationIntegrationType[] | null
}

const EVERY_CONTEXT = [
  InteractionContextType.Guild,
  InteractionContextType.BotDM,
  InteractionContextType.PrivateChannel,
] as const

type CommandBuilder = SlashCommandBuilder | ContextMenuCommandBuilder

interface CommandData {
  integrationTypes?: readonly ApplicationIntegrationType[]
  contexts?: readonly InteractionContextType[]
}

/** Discord rejects an installation context the application has not enabled. */
function supportedOf(
  requested: readonly ApplicationIntegrationType[] | undefined,
  supported: readonly ApplicationIntegrationType[],
): ApplicationIntegrationType[] {
  if (!requested) return [...supported]
  const allowed = requested.filter((type) => supported.includes(type))
  // Nothing left means the command cannot exist here; let Discord say so.
  return allowed.length > 0 ? allowed : [...requested]
}

/**
 * A command is available everywhere the application is installed unless it
 * narrows `integration_types` or `contexts` itself.
 */
function withInstallDefaults(
  command: unknown,
  supported: readonly ApplicationIntegrationType[],
): unknown {
  const apply = (builder: CommandBuilder) => {
    builder.setIntegrationTypes(
      supportedOf(builder.integration_types, supported),
    )
    if (builder.contexts === undefined) builder.setContexts(...EVERY_CONTEXT)
  }
  if (typeof command === 'function') {
    return (builder: CommandBuilder) => {
      command(builder)
      apply(builder)
    }
  }
  if (
    command instanceof SlashCommandBuilder ||
    command instanceof ContextMenuCommandBuilder
  ) {
    apply(command)
    return command
  }
  const data = command as CommandData
  return {
    ...data,
    integrationTypes: supportedOf(data.integrationTypes, supported),
    contexts: data.contexts ?? EVERY_CONTEXT,
  }
}

function withRegistrationDefaults(
  registry: ApplicationCommandRegistry,
  defaults: RegistrationDefaults,
): ApplicationCommandRegistry {
  const devGuildId = defaults.devGuildId?.toString()
  // Installation and interaction contexts only exist on global commands.
  const supported = devGuildId ? null : defaults.integrationTypes
  if (defaults.hints.length === 0 && !devGuildId && !supported) return registry
  return new Proxy(registry, {
    get(target, property, receiver) {
      if (
        property === 'registerChatInputCommand' ||
        property === 'registerContextMenuCommand'
      ) {
        return (
          command: unknown,
          options?: ApplicationCommandRegistry.RegisterOptions,
        ) => {
          target[property](
            (supported
              ? withInstallDefaults(command, supported)
              : command) as never,
            {
              ...(devGuildId ? { guildIds: [devGuildId] } : {}),
              ...options,
              idHints: [
                ...new Set([...(options?.idHints ?? []), ...defaults.hints]),
              ],
            },
          )
          return receiver
        }
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

/** Route a command's registration through stored id hints and install defaults. */
export function installRegistrationDefaults(
  command: Command,
  resolve: (command: Command) => Promise<RegistrationDefaults>,
): void {
  const register = command.registerApplicationCommands?.bind(command)
  if (!register) return
  command.registerApplicationCommands = async (registry) =>
    register(withRegistrationDefaults(registry, await resolve(command)))
}

let supportedIntegrationTypes: Promise<ApplicationIntegrationType[]> | undefined

/**
 * The installation contexts enabled for the application in the Developer
 * Portal. One request per process; a failure is not remembered.
 */
export function applicationIntegrationTypes(
  client: Client,
): Promise<ApplicationIntegrationType[]> {
  supportedIntegrationTypes ??= (async () => {
    const application = await client.application?.fetch()
    if (!application) throw new Error('The client has no application yet')
    const types = Object.keys(application.integrationTypesConfig ?? {}).map(
      (key) => Number(key) as ApplicationIntegrationType,
    )
    // An application without the field predates user installs.
    return types.length > 0 ? types : [ApplicationIntegrationType.GuildInstall]
  })().catch((error: unknown) => {
    supportedIntegrationTypes = undefined
    throw error
  })
  return supportedIntegrationTypes
}
