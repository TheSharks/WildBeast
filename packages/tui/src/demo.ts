import type {
  LocalMetricPoint,
  LocalMetricSnapshot,
} from '@thesharks/analytics'
import { startDashboard } from './index.js'

const startedAt = Date.now()
const shardIds = [0, 1, 2]
const commands = ['ping', 'tag', 'help', 'remind', 'stats']
const events = [
  'MESSAGE_CREATE',
  'PRESENCE_UPDATE',
  'GUILD_MEMBER_UPDATE',
  'INTERACTION_CREATE',
  'TYPING_START',
]
let tick = 0
let timer: NodeJS.Timeout | undefined
const stop = () => {
  clearInterval(timer)
}

// The last shard takes 20 seconds to start, to show a shard without samples.
const ready = (shard: number) => shard < 2 || Date.now() - startedAt > 20_000

const totals = new Map<string, number>()
const metric = (
  name: string,
  value: number,
  kind: LocalMetricPoint['kind'] = 'gauge',
  unit = '',
  attributes: LocalMetricPoint['attributes'] = {},
): LocalMetricPoint => ({
  name,
  description: 'Simulated data for exploring the dashboard',
  value,
  kind,
  unit,
  attributes,
  meter: 'demo',
  startTime: startedAt,
})
const counter = (
  shard: number,
  name: string,
  increase: number,
  attributes: LocalMetricPoint['attributes'] = {},
  unit = '',
) => {
  const key = JSON.stringify([shard, name, attributes])
  const total = (totals.get(key) ?? 0) + Math.max(0, increase)
  totals.set(key, total)
  return metric(name, total, 'counter', unit, attributes)
}
const snapshot = (points: LocalMetricPoint[]): LocalMetricSnapshot => ({
  collectedAt: Date.now(),
  errors: 0,
  truncated: false,
  points,
})

function shardSnapshot(shard: number): LocalMetricSnapshot {
  const wave = Math.sin(tick / 4 + shard)
  const scope = { scope: 'process' }
  const executed = commands.map((command, index) =>
    counter(
      shard,
      'discord_commands_total',
      Math.round((5 - index) * (1.2 + wave) + Math.random() * 2),
      { command, shard_id: String(shard), scope: 'guild' },
    ),
  )
  const ran = executed.reduce((total, point) => total + point.value, 0)
  return snapshot([
    ...executed,
    ...events.map((type, index) =>
      counter(
        shard,
        'discord_gateway_events_total',
        Math.round((90 / (index + 1)) * (1.5 + wave)),
        { type, shard_id: String(shard) },
      ),
    ),
    counter(shard, 'discord_command_errors_total', tick % 23 === 7 ? 1 : 0, {
      command: 'remind',
    }),
    counter(shard, 'discord_rest_rate_limited_total', tick % 31 === 0 ? 1 : 0, {
      route: '/channels/:id/messages',
      method: 'POST',
      global: 'false',
    }),
    counter(shard, 'discord_shard_reconnect_total', tick % 47 === 5 ? 1 : 0, {
      shard_id: String(shard),
    }),
    counter(shard, 'discord_tasks_total', tick % 30 === 0 ? 1 : 0, {
      task: 'bullMQMetrics',
      status: 'success',
    }),
    counter(
      shard,
      'discord_bot_cpu_seconds',
      0.12 + wave * 0.05,
      { ...scope, type: 'user' },
      's',
    ),
    metric('discord_guilds_total', 1_180 + shard * 240, 'gauge', '', scope),
    metric(
      'discord_guild_member_total',
      410_000 + shard * 95_000 + tick * 3,
      'gauge',
      '',
      scope,
    ),
    metric(
      'discord_channels_total',
      28_400 + shard * 5_100,
      'gauge',
      '',
      scope,
    ),
    metric(
      'discord_websocket_latency_seconds',
      0.045 + shard * 0.012 + wave * 0.015,
      'gauge',
      's',
      scope,
    ),
    metric(
      'discord_bot_memory_usage_bytes',
      92e6 + shard * 6e6 + wave * 8e6,
      'gauge',
      'By',
      { ...scope, type: 'heap_used' },
    ),
    metric(
      'discord_bot_memory_usage_bytes',
      412e6 + tick * 2e4,
      'gauge',
      'By',
      {
        ...scope,
        type: 'rss',
      },
    ),
    metric('bullmq_queue_waiting', tick % 4, 'gauge', '', {
      queue_name: 'tasks',
    }),
    metric('bullmq_queue_active', tick % 2, 'gauge', '', {
      queue_name: 'tasks',
    }),
    metric('bullmq_queue_failed', 0, 'gauge', '', { queue_name: 'tasks' }),
    {
      ...metric(
        'discord_command_duration_seconds',
        0.125 + wave * 0.02,
        'histogram',
        's',
        { command: 'ping', duration_scope: 'interaction' },
      ),
      count: ran,
      sum: ran * 0.125,
      min: 0.02,
      max: 0.8,
    },
  ])
}

const dashboard = startDashboard({
  status: () => ({
    title: 'DEMO / simulated data',
    phase: 'serving',
    startedAt,
    shards: shardIds.map((id) => ({
      id,
      status: ready(id) ? 'ready' : 'starting',
    })),
  }),
  sample: async () =>
    snapshot([
      metric('discord_cluster_epoch', 3),
      metric('discord_cluster_members', 2),
      metric('discord_cluster_desired_shards', shardIds.length),
    ]),
  onShutdown: stop,
  onDetach: stop,
})
if (dashboard) {
  // Lines follow the bot logger's format so the log views look like the bot's.
  const log = (level: string, message: string) =>
    console.info(
      `${new Date().toLocaleString('sv')} - ${level.padEnd(5)} - ${message}`,
    )
  const sample = () => {
    tick++
    for (const id of shardIds.filter(ready))
      dashboard.model.update(`shard:${id}`, shardSnapshot(id))
    if (tick % 7 === 0) log('WARN', 'Simulated gateway reconnect on shard 1')
    else if (tick % 23 === 7) log('ERROR', 'Simulated /remind failure')
    else log('INFO', `/${commands[tick % commands.length]} completed`)
  }
  log('INFO', 'Demo ready. Press 2 for metrics, / to search, ? for help.')
  sample()
  timer = setInterval(sample, 2_000)
  process.once('SIGTERM', () => {
    dashboard.stop()
    stop()
  })
  process.once('SIGINT', () => {
    dashboard.stop()
    stop()
  })
} else {
  console.log(
    'The demo needs an interactive terminal. Run pnpm --filter @thesharks/tui demo in a terminal.',
  )
}
