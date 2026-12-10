import { hostname } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createGauge,
  initOpenTelemetry,
  LocalMetricReader,
  Sentry,
} from '@thesharks/analytics'
import { AnalyticsLogger } from '@thesharks/analytics/bridges/sapphire-logger'
import { canStartDashboard, startDashboard } from '@thesharks/tui'
import { fetchRecommendedShardCount, ShardingManager } from 'discord.js'
import { loadEnv } from './env.mjs'
import { startHealthServer } from './fleet/health.mjs'
import { FleetManager } from './fleet/manager.mjs'
import { parseClusteringConfig } from './sharding/config.mjs'
import { connectLocalMetrics } from './telemetry/tui.mjs'
import { redisConnectionOptions } from './utils/redis.mjs'

// Load and validate before telemetry so SENTRY_DSN and OTEL_* are picked up.
const env = loadEnv()

// Defaults include the pid so two clusters on one host never share an id;
// production fleets set a stable WILDBEAST_CLUSTER_ID so restarts hash back.
const clusterId = env.WILDBEAST_CLUSTER_ID ?? `${hostname()}-${process.pid}`
process.env.WILDBEAST_CLUSTER_ID = clusterId

const tuiEnabled = canStartDashboard(env.WILDBEAST_TUI)
// Internal flag inherited only by this manager's worker threads.
process.env.WILDBEAST_TUI_METRICS = tuiEnabled ? '1' : '0'
const localMetrics = tuiEnabled ? new LocalMetricReader() : undefined
const telemetry = initOpenTelemetry({
  metricReaders: localMetrics ? [localMetrics] : [],
  serviceName: '@thesharks/discord-manager',
  namespace: '@thesharks',
  resourceAttributes: { 'cluster.id': clusterId },
  sentry: { tags: { 'cluster.id': clusterId }, profileSessionSampleRate: 0 },
})
// Load these only now. They create metric instruments as they load, and an
// instrument created before the provider above is registered never records.
// test/telemetryOrder.test.ts guards this.
const { discordShardingHost } = await import('./fleet/discord.mjs')
const { logLevelFor } = await import('./runtime/client.mjs')

const logger = new AnalyticsLogger({
  level: logLevelFor({
    trace: Boolean(env.TRACE),
    // Unset means development, as in runtime/config.mts, so the manager and
    // its workers log at the same level.
    development: (env.NODE_ENV ?? 'development') === 'development',
  }),
})
const epochGauge = createGauge(
  '@thesharks/discord-manager',
  'discord_cluster_epoch',
  'The fleet epoch this cluster is serving in',
)
const epochParkedGauge = createGauge(
  '@thesharks/discord-manager',
  'discord_cluster_epoch_parked',
  'Whether this cluster is parked waiting for an epoch migration (1) or serving (0)',
)

const clustering = parseClusteringConfig()
const manager = new ShardingManager(
  join(dirname(fileURLToPath(import.meta.url)), 'main.mjs'),
  {
    token: env.DISCORD_TOKEN,
    totalShards: clustering.totalShards,
    ...(clustering.mode === 'static'
      ? { shardList: clustering.shardList }
      : {}),
    mode: 'worker',
  },
)

const fleet: FleetManager = new FleetManager({
  clusterId,
  clustering,
  host: discordShardingHost(manager, logger, (shardId) =>
    fleet.isIntentionalStop(shardId),
  ),
  logger,
  redis: redisConnectionOptions(env),
  recommendedShards: () => fetchRecommendedShardCount(env.DISCORD_TOKEN),
  onEpoch: (state) => {
    manager.totalShards = state.totalShards
    // Workers scope their task queue by epoch, so jobs never cross into a
    // fleet with another shard total.
    process.env.WILDBEAST_EPOCH = String(state.epoch)
    epochParkedGauge.set(0, {})
    epochGauge.set(state.epoch, {})
  },
})

const startedAt = Date.now()
let disconnectMetrics: (() => void) | undefined
const dashboard = localMetrics
  ? startDashboard({
      sample: () => localMetrics.snapshot(),
      status: () => ({
        title: clusterId,
        phase: fleet.phase,
        startedAt,
        shards: [...manager.shards.values()].map((shard) => ({
          id: shard.id,
          status: shard.ready ? 'ready' : shard.worker ? 'starting' : 'down',
        })),
      }),
      onShutdown: () => void shutdown(),
      onDetach: () => {
        process.env.WILDBEAST_TUI_METRICS = '0'
        disconnectMetrics?.()
      },
    })
  : undefined
if (dashboard) disconnectMetrics = connectLocalMetrics(manager, dashboard.model)

let shutdownPromise: Promise<never> | undefined
let exitCode = 0
function shutdown(code = 0): Promise<never> {
  exitCode = Math.max(exitCode, code)
  shutdownPromise ??= (async () => {
    dashboard?.stop()
    try {
      await fleet.stop()
    } catch (error) {
      logger.error('Fleet stop failed:', error)
      Sentry.captureException(error)
      exitCode = 1
    }
    await telemetry.shutdown()
    process.exit(exitCode)
  })()
  return shutdownPromise
}

process.once('SIGINT', () => void shutdown())
process.once('SIGTERM', () => void shutdown())

logger.info(
  clustering.mode === 'autonomous'
    ? `Cluster ${clusterId} joining autonomous fleet (${clustering.totalShards} total shards)`
    : `Cluster ${clusterId} managing shards [${
        clustering.shardList === 'auto'
          ? 'auto'
          : clustering.shardList.join(', ')
      }] of ${clustering.totalShards} total`,
)
if (clustering.mode === 'autonomous') epochParkedGauge.set(1, {})

try {
  if (env.WILDBEAST_HEALTH_PORT !== undefined) {
    // Before the fleet starts, so a supervisor sees the process alive while
    // shards are still identifying.
    const health = await startHealthServer(env.WILDBEAST_HEALTH_PORT, () =>
      fleet.health(),
    )
    logger.info(`Health endpoints listening on port ${health.port}`)
  }
  await fleet.start()
} catch (error) {
  logger.fatal('Failed to start cluster:', error)
  Sentry.captureException(error)
  await shutdown(1)
}
