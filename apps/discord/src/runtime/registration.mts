import {
  type ApplicationCommandRegistry,
  type Command,
  type CommandStore,
  container,
  Events,
  Listener,
} from '@sapphire/framework'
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

/**
 * Points every command name a piece registers, and the id Discord gave each
 * of them, at that piece. Sapphire does this as part of registering; a
 * process that skips registration does it from the registered command list.
 * A name stays as the fallback for a command that list doesn't have yet.
 */
export function aliasRegisteredCommands(
  commands: Pick<CommandStore, 'values' | 'aliases'>,
  registered: Iterable<{ id: string; name: string }>,
): void {
  const pieces = new Map<string, Command>()
  for (const piece of commands.values()) {
    const registry = piece.applicationCommandRegistry
    for (const names of [
      registry.chatInputCommands,
      registry.contextMenuCommands,
    ]) {
      for (const name of names) {
        pieces.set(name, piece)
        commands.aliases.set(name, piece)
      }
    }
  }
  for (const { id, name } of registered) {
    const piece = pieces.get(name)
    if (piece) commands.aliases.set(id, piece)
  }
}

/** Sapphire's `CoreReady` listener without the registration. */
class ReadyWithoutRegistration extends Listener<typeof Events.ClientReady> {
  public constructor(context: Listener.LoaderContext) {
    super(context, { event: Events.ClientReady, once: true })
  }

  public async run(): Promise<void> {
    const { client, logger, stores } = this.container
    client.id ??= client.user?.id ?? null
    const commands = stores.get('commands')
    // Building a command records its names in the piece's registry and sends
    // nothing; Sapphire sends what was recorded only when it registers.
    for (const command of commands.values()) {
      try {
        await command.registerApplicationCommands?.(
          command.applicationCommandRegistry,
        )
      } catch (error) {
        logger.warn(`Could not build the commands of ${command.name}`, error)
      }
    }
    let registered: { id: string; name: string }[] = []
    try {
      registered = [...(await client.application!.commands.fetch()).values()]
    } catch (error) {
      logger.warn(
        'Could not fetch the registered commands; this worker finds commands by name',
        error,
      )
    }
    aliasRegisteredCommands(commands, registered)
  }
}

/**
 * Stops this process from registering application commands. Discord limits
 * how often an application's command list is overwritten, so a fleet where
 * every worker registers spends minutes waiting on that limit.
 *
 * Call it before login: it takes the place of Sapphire's `CoreReady` listener
 * while the listeners are still queued. The process reads the registered
 * command list instead, which Discord barely limits.
 */
export async function skipCommandRegistration(): Promise<void> {
  await container.stores.loadPiece({
    name: 'CoreReady',
    piece: ReadyWithoutRegistration,
    store: 'listeners',
  })
}
