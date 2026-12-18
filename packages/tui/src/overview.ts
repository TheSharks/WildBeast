import {
  bar,
  beside,
  bold,
  box,
  cell,
  compact,
  cyan,
  format,
  green,
  muted,
  red,
  row,
  type Span,
  sparkline,
  split,
  yellow,
} from './draw.js'
import { logRow } from './logs.js'
import type { DashboardModel, Series } from './model.js'
import type { DashboardStatus } from './render.js'

const sum = (points: Series[], pick = (point: Series) => point.value) =>
  points.length
    ? points.reduce((total, point) => total + pick(point), 0)
    : undefined

/** Rates move every sample, so the overview rounds them to one decimal. */
const perSecond = (value: number | undefined) =>
  value === undefined ? '--' : value.toFixed(value < 100 ? 1 : 0)

const rateOf = (points: Series[]) =>
  sum(
    points.filter((point) => point.rate !== undefined),
    (point) => point.rate ?? 0,
  )

/** Combines per-series histories sample by sample, aligned on the newest. */
function trend(points: Series[], combine: 'sum' | 'max' = 'sum'): number[] {
  const length = Math.max(0, ...points.map((point) => point.history.length))
  return Array.from({ length }, (_, index) => {
    const values = points
      .map((point) => point.history[point.history.length - length + index])
      .filter((value) => value !== undefined)
    return combine === 'max'
      ? Math.max(...values)
      : values.reduce((total, value) => total + value, 0)
  })
}

/** Whether a counter moved in roughly the last half minute. */
const moving = (points: Series[]) =>
  points.some((point) => point.history.slice(-15).some((value) => value > 0))

/** Takes the latest observation per queue name because workers observe the same Redis queue. */
export function queueTotal(points: Series[], name: string): number | undefined {
  const queues = new Map<string, Series>()
  for (const point of points) {
    if (point.name !== name) continue
    const queue = String(point.attributes.queue_name ?? '')
    const previous = queues.get(queue)
    if (!previous || point.updatedAt > previous.updatedAt)
      queues.set(queue, point)
  }
  return queues.size
    ? [...queues.values()].reduce((total, p) => total + p.value, 0)
    : undefined
}

interface Tile {
  title: string
  value: Span
  detail: string
  trend: number[]
}

interface Column {
  head: string
  width: number
  align?: 'left' | 'right'
  /** Lower numbers survive longer as the panel narrows. */
  priority: number
  cell: (shard: DashboardStatus['shards'][number]) => Span
}

export function overview(
  model: DashboardModel,
  status: DashboardStatus,
  width: number,
  height: number,
  now: number,
): string[] {
  const fresh = [...model.series.values()].filter(
    (point) => now - point.updatedAt < 10_000,
  )
  const scoped = fresh.filter(
    (point) => !model.source || point.source === model.source,
  )
  const named = Map.groupBy(scoped, (point) => point.name)
  const all = (name: string) => named.get(name) ?? []
  // A counter has no series until it first increments, so absent means zero
  // once any source reports.
  const count = (points: Series[]) =>
    sum(points) ?? (scoped.length ? 0 : undefined)

  const commands = all('discord_commands_total')
  const commandErrors = all('discord_command_errors_total')
  const latency = all('discord_websocket_latency_seconds')
  const guilds = all('discord_guilds_total')
  const memory = all('discord_bot_memory_usage_bytes')
  const rss = memory.filter((point) => point.attributes.type === 'rss')
  const heap = memory.filter((point) => point.attributes.type === 'heap_used')
  const cpu = all('discord_bot_cpu_seconds')
  const waiting = all('bullmq_queue_waiting')
  const failedJobs = queueTotal(scoped, 'bullmq_queue_failed')
  const errorShare =
    (sum(commands) ?? 0) > 0
      ? `${(((sum(commandErrors) ?? 0) / (sum(commands) ?? 1)) * 100).toFixed(2)}% of commands`
      : 'command errors'
  const largest = (points: Series[]) =>
    points.length ? Math.max(...points.map((point) => point.value)) : undefined
  // Worker threads share one process, so every shard reports the same RSS and
  // CPU time. The largest source stands for the process.
  const cpuBySource = [...Map.groupBy(cpu, (point) => point.source).values()]
  const cpuRates = cpuBySource
    .map(rateOf)
    .filter((value) => value !== undefined)

  const tiles: Tile[] = [
    {
      title: 'COMMANDS',
      value: [`${perSecond(rateOf(commands))}/s`, bold],
      detail: `${format(count(commands))} total`,
      trend: trend(commands),
    },
    {
      title: 'GATEWAY',
      value: [format(largest(latency), 's'), bold],
      detail: `${compact(rateOf(all('discord_gateway_events_total')))} events/s`,
      trend: trend(latency, 'max'),
    },
    {
      title: 'ERRORS',
      value: [
        format(count(commandErrors)),
        bold + (moving(commandErrors) ? red : ''),
      ],
      detail: errorShare,
      trend: trend(commandErrors),
    },
    {
      title: 'GUILDS',
      value: [format(sum(guilds)), bold],
      detail: `${compact(sum(all('discord_guild_member_total')))} members`,
      trend: trend(guilds),
    },
    {
      title: 'QUEUE',
      value: [
        `${format(queueTotal(scoped, 'bullmq_queue_waiting'))} waiting`,
        bold,
      ],
      detail: `${format(queueTotal(scoped, 'bullmq_queue_active'))} active · ${format(failedJobs)} failed`,
      trend: trend(waiting, 'max'),
    },
    {
      title: 'MEMORY',
      value: [format(largest(rss), 'By'), bold],
      detail: `heap ${format(sum(heap), 'By')}`,
      trend: trend(rss, 'max'),
    },
    {
      title: 'CPU',
      value: [
        cpuRates.length ? `${(Math.max(...cpuRates) * 100).toFixed(0)}%` : '--',
        bold,
      ],
      detail: 'of one core',
      trend: trend(cpuBySource[0] ?? []),
    },
  ]

  const tileHeight = height >= 26 ? 5 : height >= 17 ? 4 : 3
  const tileCount = Math.max(2, Math.min(tiles.length, Math.floor(width / 20)))
  const tileRow = beside(
    ...split(
      width,
      tiles.slice(0, tileCount).map(() => 1),
    ).map((size, index) => {
      const tile = tiles[index]
      const inner = size - 4
      const spark = row(inner, [sparkline(tile.trend.slice(-inner)), cyan])
      return box(
        size,
        tileHeight,
        { title: tile.title },
        tileHeight === 5
          ? [row(inner, tile.value), row(inner, [tile.detail, muted]), spark]
          : [row(inner, tile.value, '  ', [tile.detail, muted]), spark],
      )
    }),
  )

  const shardSeries = Map.groupBy(fresh, (point) => point.source)
  const ofShard = (id: number, name: string) =>
    (shardSeries.get(`shard:${id}`) ?? []).filter((p) => p.name === name)
  const columns: Column[] = [
    {
      head: 'SHARD',
      width: 6,
      priority: 0,
      cell: (shard) => `#${shard.id}`,
    },
    {
      head: 'STATUS',
      width: 10,
      priority: 0,
      cell: (shard) =>
        shard.status === 'ready'
          ? ['● ready', green]
          : shard.status === 'starting'
            ? ['◐ starting', yellow]
            : [`○ ${shard.status}`, red],
    },
    {
      head: 'GUILDS',
      width: 7,
      align: 'right',
      priority: 3,
      cell: (shard) => compact(sum(ofShard(shard.id, 'discord_guilds_total'))),
    },
    {
      head: 'LATENCY',
      width: 9,
      align: 'right',
      priority: 2,
      cell: (shard) =>
        format(
          largest(ofShard(shard.id, 'discord_websocket_latency_seconds')),
          's',
        ),
    },
    {
      head: 'HEAP',
      width: 10,
      align: 'right',
      priority: 5,
      cell: (shard) =>
        format(
          sum(
            ofShard(shard.id, 'discord_bot_memory_usage_bytes').filter(
              (point) => point.attributes.type === 'heap_used',
            ),
          ),
          'By',
        ),
    },
    {
      head: 'CMD/S',
      width: 6,
      align: 'right',
      priority: 4,
      cell: (shard) =>
        perSecond(rateOf(ofShard(shard.id, 'discord_commands_total'))),
    },
    {
      head: 'EVENTS/S',
      width: 8,
      align: 'right',
      priority: 6,
      cell: (shard) =>
        compact(rateOf(ofShard(shard.id, 'discord_gateway_events_total'))),
    },
    {
      head: 'SAMPLE',
      width: 7,
      align: 'right',
      priority: 1,
      cell: (shard) => {
        const sample = model.sources.get(`shard:${shard.id}`)
        if (!sample) return ['waiting', muted]
        const age = now - sample.collectedAt
        return age >= 10_000
          ? ['STALE', yellow]
          : `${Math.max(0, Math.floor(age / 1_000))}s ago`
      },
    },
    {
      head: 'EVENTS',
      width: 16,
      priority: 7,
      cell: (shard) => [
        sparkline(
          trend(ofShard(shard.id, 'discord_gateway_events_total')).slice(-16),
        ),
        cyan,
      ],
    },
  ]
  const shardsPanel = (size: number, rows: number) => {
    const inner = size - 4
    const shown: Column[] = []
    let used = 0
    for (const column of [...columns].sort((a, b) => a.priority - b.priority)) {
      if (used + column.width + (shown.length ? 1 : 0) > inner) continue
      used += column.width + (shown.length ? 1 : 0)
      shown.push(column)
    }
    const visible = columns.filter((column) => shown.includes(column))
    const line = (cells: (column: Column) => Span) =>
      row(
        inner,
        ...visible.flatMap((column): Span[] => {
          const span = cells(column)
          const text = cell(
            typeof span === 'string' ? span : span[0],
            column.width,
            column.align,
          )
          return [typeof span === 'string' ? text : [text, span[1]], ' ']
        }),
      )
    const space = rows - 3
    const overflow = status.shards.length > space
    const listed = status.shards.slice(0, overflow ? space - 1 : space)
    const hidden = status.shards.slice(listed.length)
    const epoch = sum(all('discord_cluster_epoch'))
    const clusters = sum(all('discord_cluster_members'))
    const fleet = [
      epoch === undefined ? '' : `epoch ${format(epoch)}`,
      clusters === undefined ? '' : `${format(clusters)} clusters`,
    ]
      .filter(Boolean)
      .join(' · ')
    return box(
      size,
      rows,
      { title: 'SHARDS', note: fleet ? [[fleet, muted]] : [] },
      [
        line((column) => [column.head, muted]),
        ...listed.map((shard) => line((column) => column.cell(shard))),
        ...(overflow
          ? [
              row(inner, [
                `+${hidden.length} more, ${hidden.filter((s) => s.status === 'ready').length} ready`,
                muted,
              ]),
            ]
          : []),
        ...(status.shards.length
          ? []
          : [row(inner, ['Waiting for shard workers...', muted])]),
      ],
    )
  }

  const ranked = (points: Series[], label: string) =>
    [
      ...Map.groupBy(points, (point) =>
        String(point.attributes[label] ?? 'unknown'),
      ),
    ]
      .map(([name, group]) => ({
        name,
        total: sum(group) ?? 0,
        rate: rateOf(group),
      }))
      // By total, so rows hold their place between samples.
      .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
  const rankPanel = (
    title: string,
    empty: string,
    entries: ReturnType<typeof ranked>,
    size: number,
    rows: number,
  ) => {
    const inner = size - 4
    const nameWidth = Math.min(
      Math.floor(inner * 0.45),
      Math.max(4, ...entries.map((entry) => entry.name.length)),
    )
    const showRate = inner >= 34
    const barWidth = Math.max(0, inner - nameWidth - 8 - (showRate ? 8 : 0))
    const top = entries[0]?.total || 1
    return box(
      size,
      rows,
      {
        title,
        note:
          entries.length > rows - 2
            ? [[`${rows - 2} of ${entries.length}`, muted]]
            : [],
      },
      entries.length
        ? entries.map((entry) =>
            row(
              inner,
              cell(entry.name, nameWidth),
              ' ',
              [bar(entry.total / top, barWidth), cyan],
              cell(compact(entry.total), 7, 'right'),
              [cell(`${perSecond(entry.rate)}/s`, 8, 'right'), muted],
            ),
          )
        : [row(inner, [empty, muted])],
    )
  }
  const commandsPanel = (size: number, rows: number) =>
    rankPanel(
      'TOP COMMANDS',
      'No commands run yet.',
      ranked(commands, 'command'),
      size,
      rows,
    )
  const eventsPanel = (size: number, rows: number) =>
    rankPanel(
      'GATEWAY EVENTS',
      'No gateway events yet.',
      ranked(all('discord_gateway_events_total'), 'type'),
      size,
      rows,
    )

  const health: [label: string, points: Series[]][] = [
    [
      'Command errors',
      [...commandErrors, ...all('discord_context_command_errors_total')],
    ],
    ['Client errors', all('discord_errors_total')],
    ['Client warnings', all('discord_warnings_total')],
    ['REST rate limits', all('discord_rest_rate_limited_total')],
    ['Shard reconnects', all('discord_shard_reconnect_total')],
    ['Shard disconnects', all('discord_shard_disconnect_total')],
    ['Shard deaths', all('discord_manager_shard_deaths_total')],
    [
      'Task failures',
      all('discord_tasks_total').filter((p) => p.attributes.status === 'error'),
    ],
    ['Commands denied', all('discord_command_denied_total')],
    [
      'Unhandled errors',
      [
        ...all('process_unhandled_rejection_total'),
        ...all('process_uncaught_exception_total'),
      ],
    ],
  ]
  const healthPanel = (size: number, rows: number) => {
    const inner = size - 4
    const entry = (label: string, value: number | undefined, hot: boolean) =>
      row(inner - 7, [label, value ? '' : muted]) +
      row(7, [
        cell(`${hot ? '▲ ' : ''}${compact(value)}`, 7, 'right'),
        hot ? bold + yellow : value ? '' : muted,
      ])
    return box(
      size,
      rows,
      { title: 'HEALTH', note: [['since start', muted]] },
      [
        ...health.map(([label, points]) =>
          entry(label, count(points), moving(points)),
        ),
        entry('Failed jobs', failedJobs, false),
      ],
    )
  }

  const rest = height - tileHeight
  const room = rest - Math.max(4, Math.floor(rest * 0.3))
  const shardsHeight = Math.max(4, status.shards.length + 3)
  const tall = Math.max(
    3,
    Math.min(room, Math.max(shardsHeight, health.length + 3)),
  )
  // Shards take the rows they need and top commands fill the column below.
  const shardColumn = (size: number) =>
    tall - shardsHeight >= 4
      ? [
          ...shardsPanel(size, shardsHeight),
          ...commandsPanel(size, tall - shardsHeight),
        ]
      : shardsPanel(size, tall)
  let middle: string[]
  if (width >= 110) {
    const [a, b, c] = split(width, [46, 30, 24])
    middle = beside(shardColumn(a), eventsPanel(b, tall), healthPanel(c, tall))
  } else if (width >= 72) {
    const [a, b] = split(width, [60, 40])
    middle = beside(shardColumn(a), healthPanel(b, tall))
  } else {
    middle = shardsPanel(width, Math.max(3, Math.min(room, shardsHeight)))
  }

  const logsHeight = rest - middle.length
  const warnings = model.logs.filter((log) => log.level === 'warn').length
  const errors = model.logs.filter((log) => log.level === 'error').length
  return [
    ...tileRow,
    ...middle,
    ...box(
      width,
      logsHeight,
      {
        title: 'RECENT LOGS',
        note: [
          [`${warnings} warn`, warnings ? yellow : muted],
          [' · ', muted],
          [`${errors} error`, errors ? red : muted],
        ],
      },
      model.logs
        .slice(-Math.max(1, logsHeight - 2))
        .map((log) => logRow(log, width - 4)),
    ),
  ]
}
