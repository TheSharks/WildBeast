import { resolve } from 'node:path'
import { z } from 'zod'
import { parsePremiumSkus } from './premium/skus.mjs'

/**
 * Shape of the environment WildBeast cares about. Unknown variables pass
 * through untouched; empty strings are treated as absent (a commented-out
 * or blank line in .env must not count as a value).
 */
export const envSchema = z
  .object({
    DISCORD_TOKEN: z
      .string()
      .min(1, 'DISCORD_TOKEN (or its legacy alias BOT_TOKEN) is required'),
    DATABASE_URL: z
      .string()
      .min(1, 'DATABASE_URL is required (for example postgresql://...)')
      .refine(
        (value) =>
          value.startsWith('postgres://') || value.startsWith('postgresql://'),
        'DATABASE_URL must be a postgres:// or postgresql:// URL',
      ),
    NODE_ENV: z.string().optional(),
    TRACE: z.string().optional(),
    WILDBEAST_TUI: z.enum(['auto', 'on', 'off']).optional(),
    // Full Redis URL (redis://, rediss:// or unix://). When set it
    // overrides REDIS_HOST/PORT/PASSWORD/DB; otherwise those parts apply.
    REDIS_URL: z
      .string()
      .min(1)
      .refine(
        (value) =>
          value.startsWith('redis://') ||
          value.startsWith('rediss://') ||
          value.startsWith('unix://'),
        'REDIS_URL must be a redis://, rediss:// or unix:// URL',
      )
      .optional(),
    REDIS_HOST: z.string().min(1).optional(),
    REDIS_PORT: z.coerce.number().int().min(1).max(65_535).optional(),
    REDIS_PASSWORD: z.string().optional(),
    // Unset leaves the health server off.
    WILDBEAST_HEALTH_PORT: z.coerce
      .number()
      .int()
      .min(1)
      .max(65_535)
      .optional(),
    // Redis logical database index: 0-15 on defaults, up to 16383 with a
    // custom `databases` setting, so only the Redis hard limit is enforced.
    REDIS_DB: z.coerce.number().int().min(0).max(16_383).optional(),
    SENTRY_DSN: z.url().optional(),
    SENTRY_PROFILE_SESSION_SAMPLE_RATE: z.coerce
      .number()
      .min(0)
      .max(1)
      .optional(),
    // Where Discord REST requests go when a rate limit proxy such as
    // discordjs/proxy sits in front of Discord, e.g. http://proxy:8080/api.
    // Unset means Discord itself.
    WILDBEAST_DISCORD_API_URL: z
      .url()
      .refine(
        (value) => value.startsWith('http://') || value.startsWith('https://'),
        'WILDBEAST_DISCORD_API_URL must be an http:// or https:// URL',
      )
      .optional(),
    WILDBEAST_CLUSTER_ID: z.string().min(1).optional(),
    WILDBEAST_CLUSTERING_MODE: z.enum(['static', 'autonomous']).optional(),
    // When set, commands register in this guild instead of globally, so
    // development iterations show up instantly.
    WILDBEAST_DEV_GUILD_ID: z.string().regex(/^\d+$/).optional(),
    // Shown by /invite instead of the generated OAuth URL when set.
    WILDBEAST_INVITE_OVERRIDE: z.url().optional(),
    // Comma-separated `skuId:tier` or `skuId:tier:scope` entries mapping the
    // app's monetization SKUs to premium tiers, with scope (user/guild)
    // matching the kind of subscription the SKU is sold as, e.g.
    // "1315790123456789:premium:guild". Unset means premium is off:
    // everything runs at the free tier.
    WILDBEAST_PREMIUM_SKUS: z
      .string()
      .optional()
      .superRefine((value, ctx) => {
        if (value === undefined) return
        try {
          parsePremiumSkus(value)
        } catch (error) {
          ctx.addIssue({ code: 'custom', message: (error as Error).message })
        }
      }),
    // Comma-separated user ids allowed to run owner-only commands (/flags).
    // Unset means owner-only commands deny everyone.
    WILDBEAST_OWNER_IDS: z
      .string()
      .regex(
        /^\d+(,\s*\d+)*$/,
        'WILDBEAST_OWNER_IDS must be comma-separated user ids',
      )
      .optional(),
    // Comma-separated guild ids where operator commands (/flags) are placed.
    // Merged with the operators.commandGuilds runtime setting.
    WILDBEAST_OPERATOR_GUILD_IDS: z
      .string()
      .regex(
        /^\d+(,\s*\d+)*$/,
        'WILDBEAST_OPERATOR_GUILD_IDS must be comma-separated guild ids',
      )
      .optional(),
    // Base URL of an OFREP-compatible feature flag service (flagd, GO
    // Feature Flag, ...). Optional: without it, command/task gates,
    // experiments and remote limit overrides use their in-code defaults.
    WILDBEAST_OFREP_URL: z.url().optional(),
    // Bearer token sent to the OFREP service, for providers that need auth.
    WILDBEAST_OFREP_TOKEN: z.string().optional(),
    // Seconds a flag evaluation is reused before asking the OFREP service
    // again (default 30). Remote changes take up to this long to apply;
    // 0 evaluates every time.
    WILDBEAST_OFREP_CACHE_TTL: z.coerce.number().int().nonnegative().optional(),
    // Replaces the dots of a flag key in requests to the OFREP service
    // (default "."), for services whose keys cannot contain dots: "-" asks
    // Flipt for features-commands-ping.
    WILDBEAST_OFREP_KEY_SEPARATOR: z.string().optional(),
    WILDBEAST_SHARDING_START: z.coerce.number().int().nonnegative().optional(),
    WILDBEAST_SHARDING_END: z.coerce.number().int().nonnegative().optional(),
    WILDBEAST_SHARDING_TOTAL: z.coerce.number().int().positive().optional(),
    // Fleet epoch assigned by the cluster manager to shard workers
    // (autonomous mode). Validated numerically so a corrupt value fails at
    // boot instead of scoping the task queue to a NaN prefix.
    WILDBEAST_EPOCH: z.coerce.number().int().nonnegative().optional(),
  })
  .superRefine((env, ctx) => {
    // Command registration bulk-overwrites each scope with the full desired
    // set. With a dev guild configured the global set is empty, so letting
    // this combination reach a production bot would deregister every global
    // command the moment it boots.
    if (env.WILDBEAST_DEV_GUILD_ID && env.NODE_ENV === 'production') {
      ctx.addIssue({
        code: 'custom',
        path: ['WILDBEAST_DEV_GUILD_ID'],
        message:
          'WILDBEAST_DEV_GUILD_ID must not be set when NODE_ENV is production: ' +
          'commands would register only in that guild and all global commands would be removed',
      })
    }
  })

export type Env = z.infer<typeof envSchema>

/**
 * Validate an environment. Range/mode semantics of the sharding variables
 * are validated separately by `parseClusteringConfig`; this gate covers
 * presence and shape so misconfiguration fails at boot with a readable
 * message instead of deep inside discord.js or ioredis.
 */
export function validateEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const candidate: Record<string, string | undefined> = {
    ...source,
    // v8 configurations used BOT_TOKEN.
    // A blank DISCORD_TOKEN= line must not hide the alias.
    DISCORD_TOKEN: source.DISCORD_TOKEN || source.BOT_TOKEN,
  }
  for (const [key, value] of Object.entries(candidate)) {
    if (value === '') {
      delete candidate[key]
    }
  }

  const result = envSchema.safeParse(candidate)
  if (!result.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(result.error)}`)
  }
  return result.data
}

/**
 * Load the app's .env file (when present) into process.env and validate the
 * result. Called once by the cluster manager before anything else; workers
 * inherit the already-validated environment.
 */
export function loadEnv(): Env {
  try {
    process.loadEnvFile(resolve(import.meta.dirname, '../.env'))
  } catch (error) {
    // No .env file is fine: production environments inject real env vars.
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error
    }
  }

  const env = validateEnv()
  // Make the resolved token canonical for everything downstream
  // (ShardingManager, workers via shared env).
  process.env.DISCORD_TOKEN = env.DISCORD_TOKEN
  return env
}
