import '@sapphire/plugin-hmr/register'
import '@sapphire/plugin-i18next/register'
import '@sapphire/plugin-scheduled-tasks/register'
import '@thesharks/analytics/register'

import { join } from 'node:path'
import {
  ApplicationCommandRegistries,
  container,
  LogLevel,
  RegisterBehavior,
  SapphireClient,
} from '@sapphire/framework'
import {
  type InternationalizationContext,
  i18next,
} from '@sapphire/plugin-i18next'
import {
  type Client,
  type ClientOptions,
  GatewayIntentBits,
  type WebSocketOptions,
} from 'discord.js'
import ICU from 'i18next-icu'
import type { Redis } from 'ioredis'
import {
  IDENTIFY_WINDOW_MILLIS,
  RedisIdentifyThrottler,
} from '../sharding/identifyThrottler.mjs'
import type { AppConfig } from './config.mjs'
import { taskQueueName } from './task-queue.mjs'

// Strings are ICU messages, so a plural or a select stays in one string.
i18next.use(
  new ICU({
    // A string that fails to parse shows unformatted; say which one.
    parseErrorHandler: (error, key, message) => {
      container.logger.warn(
        `Translation ${key} is not a valid ICU message`,
        error,
      )
      return message
    },
  }),
)

// Bulk overwrite keeps deploys atomic and removes deleted commands.
ApplicationCommandRegistries.setDefaultBehaviorWhenNotIdentical(
  RegisterBehavior.BulkOverwrite,
)

const here = import.meta.dirname

export function logLevelFor(config: Pick<AppConfig, 'trace' | 'development'>) {
  return config.trace
    ? LogLevel.Trace
    : config.development
      ? LogLevel.Debug
      : LogLevel.Info
}

/** Sapphire loads application pieces from this directory. */
export const PIECES_DIRECTORY = join(here, '..')
export const LANGUAGES_DIRECTORY = join(here, '..', 'languages')

export function languageFor(
  context: Pick<
    InternationalizationContext,
    'interactionLocale' | 'interactionGuildLocale' | 'guild'
  >,
  languages: { has(locale: string): boolean },
): string {
  const locale =
    context.interactionLocale ??
    context.interactionGuildLocale ??
    context.guild?.preferredLocale
  return locale && languages.has(locale) ? locale : 'en-US'
}

export function createSapphireClient(config: AppConfig, redis: Redis): Client {
  const options: ClientOptions = {
    intents: [GatewayIntentBits.Guilds],
    // Replies echo user input and third-party text, so nothing pings unless a
    // reply asks for it.
    allowedMentions: { parse: [] },
    tasks: { queue: taskQueueName(config), bull: { connection: config.redis } },
    // listeners/logging/tasks.mts logs and reports task errors; the plugin's
    // own listener would log each one a second time, deferrals included.
    loadScheduledTaskErrorListeners: false,
    baseUserDirectory: PIECES_DIRECTORY,
    logger: { level: logLevelFor(config) },
    // Development only: reload a piece when `tsc --watch` rewrites its file in
    // dist. Only the piece's own module reloads; restart after changing code
    // it imports (integrations, services, base classes).
    hmr: { enabled: config.development },
    // A rate limit proxy tracks Discord's buckets for every cluster at once;
    // each cluster on its own only sees the requests it made itself.
    ...(config.discordApiUrl ? { rest: { api: config.discordApiUrl } } : {}),
    ws: {
      // The identify budget is per token, fleet wide; coordinate through Redis.
      buildIdentifyThrottler: async (
        manager: Parameters<
          NonNullable<WebSocketOptions['buildIdentifyThrottler']>
        >[0],
      ) => {
        const info = await manager.fetchGatewayInformation()
        return new RedisIdentifyThrottler(
          redis,
          info.session_start_limit.max_concurrency,
          IDENTIFY_WINDOW_MILLIS,
          {
            keyPrefix: config.identifyKeyPrefix,
            onWarn: (message) => client.logger.warn(message),
          },
        )
      },
    },
    i18n: {
      defaultLanguageDirectory: LANGUAGES_DIRECTORY,
      fetchLanguage: (context: InternationalizationContext) =>
        languageFor(context, container.i18n.languages),
    },
  }
  const client = new SapphireClient(options)
  return client
}
