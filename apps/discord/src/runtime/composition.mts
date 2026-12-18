import { container } from '@sapphire/framework'
import { createDatabase, sql } from '@thesharks/drizzle'
import type { Client } from 'discord.js'
import { Redis } from 'ioredis'
import { PostgresCommandIds } from '../adapters/command-ids-postgres.mjs'
import { DiscordAppEmojis } from '../adapters/emojis-discord.mjs'
import { DiscordEntitlements } from '../adapters/entitlements-discord.mjs'
import { PostgresEntitlements } from '../adapters/entitlements-postgres.mjs'
import { DiscordOperatorCommands } from '../adapters/operator-commands-discord.mjs'
import {
  DiscordReminders,
  reminderText,
} from '../adapters/reminders-discord.mjs'
import { PostgresReminders } from '../adapters/reminders-postgres.mjs'
import { DiscordTagCommands } from '../adapters/tag-commands-discord.mjs'
import { PostgresTags } from '../adapters/tags-postgres.mjs'
import { AppEmojis } from '../emojis/service.mjs'
import { Experiments } from '../features/experiments.mjs'
import { FeatureFlags, ofrepProvider } from '../features/flags.mjs'
import { CommandGates } from '../features/gates.mjs'
import {
  type OperatorCommandGateway,
  OperatorCommands,
  parseGuildList,
} from '../operators/service.mjs'
import {
  clampLimitOverride,
  getLimit,
  limitFlagKey,
} from '../premium/limits.mjs'
import type {
  EntitlementRepository,
  EntitlementSource,
} from '../premium/model.mjs'
import { EntitlementSynchronizer, PremiumService } from '../premium/service.mjs'
import { PremiumTagLimits } from '../premium/tag-limits.mjs'
import { ReminderService } from '../reminders/service.mjs'
import { takeFleetSlot } from '../sharding/fleetSlot.mjs'
import type { ScopedCommand } from '../structures/command.mjs'
import type { TagCommandGateway } from '../tags/model.mjs'
import { TagReconciler } from '../tags/reconciler.mjs'
import { TagService } from '../tags/service.mjs'
import { meter } from '../telemetry/meter.mjs'
import {
  ApplicationRuntime,
  type ResourceFactory,
  type StopReason,
} from './application.mjs'
import { createSapphireClient } from './client.mjs'
import type { AppConfig } from './config.mjs'
import { skipCommandRegistration } from './registration.mjs'
import { type AppServices, readyClient } from './services.mjs'
import { ownsTask } from './task-queue.mjs'
import { WorkScope } from './work.mjs'

export interface CompositionLogger {
  debug(...values: readonly unknown[]): void
  info(...values: readonly unknown[]): void
  warn(...values: readonly unknown[]): void
  error(...values: readonly unknown[]): void
}

export type DatabaseConnection = ReturnType<typeof createDatabase>

// Discord allows two gateway information requests per five seconds per
// token; one login per window keeps the fleet under that with margin.
const GATEWAY_INFORMATION_WINDOW_MILLIS = 2_750

const limitOverrideFallbackCounter = meter.createCounter(
  'discord_premium_limit_override_fallbacks_total',
  {
    description: 'Remote limit overrides rejected as invalid',
  },
)

export interface RedisConnection {
  connect(): Promise<void>
  quit(): Promise<unknown>
  disconnect(): void
}

/** Seams for composition tests; production leaves them unset. */
export interface CompositionOptions {
  logger: CompositionLogger
  telemetry?: { shutdown(): Promise<void> }
  openDatabase?: (
    url: string,
    onIdleError?: (error: Error) => void,
  ) => DatabaseConnection
  openRedis?: (config: AppConfig) => Redis
  createClient?: (config: AppConfig, redis: Redis) => Client
  entitlementSource?: EntitlementSource
  entitlementRepository?: EntitlementRepository
  tagCommandGateway?: TagCommandGateway
  operatorCommandGateway?: OperatorCommandGateway
  flags?: FeatureFlags
}

export interface ComposedApplication {
  runtime: ApplicationRuntime
  services: AppServices
  /** The Discord client, once the gateway resource has opened. */
  client(): Client
}

async function ping(connection: DatabaseConnection): Promise<void> {
  const outOfDate = new Error('Database schema is out of date: run migrations')
  // The mirror state row is created by migration 0010 and the reminder table
  // by 0013; without either, the schema predates this build.
  const result = await connection.db
    .execute(
      sql`SELECT 1 FROM "EntitlementMirrorState" WHERE id = 1 AND to_regclass('"Reminder"') IS NOT NULL`,
    )
    .catch((error: unknown) => {
      // 42P01 is undefined_table: no migration has run on this database.
      const code = (error as { cause?: { code?: string } }).cause?.code
      throw code === '42P01' ? outOfDate : error
    })
  if (result.rows.length !== 1) throw outOfDate
}

export function composeApplication(
  config: AppConfig,
  options: CompositionOptions,
): ComposedApplication {
  const { logger } = options
  const work = new WorkScope()
  const state: {
    database?: DatabaseConnection
    redis?: Redis
    client?: Client
  } = {}
  const client = () => {
    if (!state.client) throw new Error('Discord client has not been created')
    return state.client
  }
  const ready = () => readyClient(client())

  const flags =
    options.flags ??
    new FeatureFlags({
      ...(config.flags.url
        ? {
            provider: ofrepProvider({
              url: config.flags.url,
              ...(config.flags.token ? { token: config.flags.token } : {}),
              ...(config.flags.keySeparator
                ? { keySeparator: config.flags.keySeparator }
                : {}),
            }),
          }
        : {}),
      cacheTtlMs: config.flags.cacheTtlMs,
      baseContext: {
        environment: config.environment,
        ...(config.clusterId ? { clusterId: config.clusterId } : {}),
        ...(config.shardId !== undefined ? { shardId: config.shardId } : {}),
      },
      logger,
    })

  // Repositories bind to the connection lazily: services are constructed once,
  // before any resource opens, and only run after the runtime is ready.
  const database = () => {
    if (!state.database) throw new Error('Database is not open')
    return state.database
  }
  const entitlementRepository =
    options.entitlementRepository ??
    new PostgresEntitlements(() => database().db)
  const tagRepository = new PostgresTags({
    get db() {
      return database().db
    },
    withSession: (work) => database().withSession(work),
  })
  const commandIds = new PostgresCommandIds(() => database().db)

  const premium = new PremiumService(
    entitlementRepository,
    config.premiumSkus,
    Date.now,
    config.schedules.entitlementStaleAfterMs,
  )
  const entitlements = new EntitlementSynchronizer(
    entitlementRepository,
    options.entitlementSource ?? new DiscordEntitlements(ready),
  )
  const tagLimits = new PremiumTagLimits(
    premium,
    {
      evaluate: (key, fallback, context) =>
        flags.limitDetails(limitFlagKey(key), fallback, {
          targetingKey: context.guildId.toString(),
          guildId: context.guildId.toString(),
          ...(context.userId !== undefined
            ? { userId: context.userId.toString() }
            : {}),
          tier: context.tier,
        }),
    },
    (key, raw, fallback) => {
      limitOverrideFallbackCounter.add(1, { key })
      logger.warn(
        `Invalid limit override for ${limitFlagKey(key)}: ${String(raw)}; using registry fallback ${fallback}`,
      )
    },
  )
  const reminders = new ReminderService(
    new PostgresReminders(() => database().db),
    async ({ userId, grants }) => {
      const key = 'reminders.maxPerUser'
      const tier = premium.forInteraction(grants, 'user', userId)
      const fallback = getLimit(key, tier)
      const raw = await flags.limit(limitFlagKey(key), fallback, {
        targetingKey: userId.toString(),
        userId: userId.toString(),
        tier,
      })
      const limit = clampLimitOverride(raw, fallback)
      if (limit !== raw) {
        limitOverrideFallbackCounter.add(1, { key })
        logger.warn(
          `Invalid limit override for ${limitFlagKey(key)}: ${String(raw)}; using registry fallback ${fallback}`,
        )
      }
      return limit
    },
  )
  const emojis = new AppEmojis(new DiscordAppEmojis(ready))
  const reminderSender = new DiscordReminders(ready, reminderText, () =>
    emojis.text('reminder'),
  )
  const reservedCommandNames = () =>
    new Set(
      [...container.stores.get('commands').keys()].map((name) =>
        name.toLowerCase(),
      ),
    )
  const tags = new TagService(tagRepository, tagLimits, reservedCommandNames)
  const tagReconciler = new TagReconciler(
    tagRepository,
    options.tagCommandGateway ?? new DiscordTagCommands(ready),
    (guildId) => tagLimits.forBackground(guildId),
    reservedCommandNames,
  )
  const gates = new CommandGates(flags, premium)
  const operatorCommands = new OperatorCommands(
    () =>
      [...container.stores.get('commands').values()].flatMap((command) => {
        const scoped = command as ScopedCommand
        return scoped.scope === 'operator' && scoped.operatorCommand
          ? [{ name: scoped.name, data: scoped.operatorCommand }]
          : []
      }),
    async () => {
      const setting = await flags.setting('operators.commandGuilds', {
        targetingKey: 'task:operatorCommandReconcile',
        task: 'operatorCommandReconcile',
      })
      return new Set([
        ...config.operatorGuildIds,
        ...parseGuildList(setting.value),
      ])
    },
    options.operatorCommandGateway ?? new DiscordOperatorCommands(ready),
    commandIds,
  )
  const services: AppServices = {
    config,
    work,
    flags,
    gates,
    experiments: new Experiments(flags),
    premium,
    entitlements,
    tags,
    tagLimits,
    tagReconciler,
    emojis,
    reminders,
    reminderSender,
    commandIds,
    operatorCommands,
    reservedCommandNames,
  }

  const factories: ResourceFactory[] = []
  if (options.telemetry) {
    const telemetry = options.telemetry
    factories.push({
      name: 'telemetry',
      open: async () => ({ close: () => telemetry.shutdown() }),
    })
  }
  factories.push(
    {
      name: 'database',
      open: async () => {
        const connection = (options.openDatabase ?? createDatabase)(
          config.databaseUrl,
          (error) => logger.warn('Lost an idle database connection:', error),
        )
        try {
          await ping(connection)
        } catch (error) {
          await connection.close().catch(() => undefined)
          throw error
        }
        state.database = connection
        return {
          close: async () => {
            state.database = undefined
            await connection.close()
          },
        }
      },
    },
    {
      name: 'redis',
      open: async () => {
        const redis =
          options.openRedis?.(config) ??
          new Redis({ ...config.redis, lazyConnect: true })
        try {
          await redis.connect()
        } catch (error) {
          redis.disconnect()
          throw error
        }
        state.redis = redis
        return {
          close: async () => {
            state.redis = undefined
            try {
              await redis.quit()
            } finally {
              redis.disconnect()
            }
          },
        }
      },
    },
    {
      name: 'flags',
      open: async () => {
        await flags.open()
        return { close: () => flags.close() }
      },
    },
    {
      name: 'gateway',
      open: async (signal) => {
        const discord = (options.createClient ?? createSapphireClient)(
          config,
          state.redis!,
        )
        container.app = services
        state.client = discord
        try {
          // Fleet-wide work belongs to shard 0's worker, registration included.
          if (!ownsTask(config.shardIds, 0)) await skipCommandRegistration()
          // Login asks Discord for gateway information, and every worker of
          // the fleet shares that route's limit; they take turns.
          await takeFleetSlot(
            state.redis!,
            `${config.identifyKeyPrefix}:gateway-information`,
            GATEWAY_INFORMATION_WINDOW_MILLIS,
            signal,
            {
              onRedisError: (error) =>
                logger.warn(
                  'Could not take the gateway information lock; login waits until Redis answers',
                  error,
                ),
            },
          )
          await discord.login(config.discordToken)
        } catch (error) {
          await discord.destroy().catch(() => undefined)
          state.client = undefined
          throw error
        }
        // A worker always identifies: Discord sends READY, and with it the
        // user, application and guilds, only for a new session. A session
        // resumed in a new process would leave the client without them.
        return { close: () => discord.destroy() }
      },
    },
    {
      name: 'tasks',
      // Opened last so it closes first: the queue worker stops taking jobs
      // before the gateway and storage go away. Jobs in flight were admitted
      // through the work scope, so draining already waited for them.
      open: async () => ({
        close: async () => {
          await container.tasks?.close()
        },
      }),
    },
  )
  const runtime = new ApplicationRuntime(factories, config.drainTimeoutMs, work)
  return { runtime, services, client }
}
