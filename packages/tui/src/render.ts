import {
  bold,
  box,
  cell,
  cyan,
  duration,
  green,
  inverse,
  measure,
  muted,
  red,
  row,
  type Span,
  spread,
  yellow,
} from './draw.js'
import { logsView } from './logs.js'
import { metricsView } from './metrics.js'
import type { DashboardModel } from './model.js'
import { overview } from './overview.js'

export interface DashboardStatus {
  title: string
  phase: string
  startedAt: number
  shards: { id: number; status: string }[]
}

const keys: [key: string, action: string][] = [
  ['1 2 3, Tab', 'Switch between overview, metrics and logs'],
  ['Up Down, j k', 'Select a metric or scroll logs'],
  ['PgUp PgDn', 'Move ten rows'],
  ['Home End', 'First or last metric, oldest or live logs'],
  ['/', 'Search metric names, meters, labels or log text'],
  ['Enter, Esc', 'Finish the search, clear the filter'],
  ['s', 'Cycle the metric source'],
  ['e', 'Show only warnings and errors in logs'],
  ['Space', 'Freeze the display, skipping new samples and logs'],
  ['q', 'Return to plain logs, the bot keeps running'],
  ['Ctrl+C', 'Stop the bot gracefully'],
  ['?', 'Toggle this help'],
]

const legend: [mark: Span, meaning: string][] = [
  [['●', green], 'Shard is ready'],
  [['◐', yellow], 'Shard is starting'],
  [['○', red], 'Shard is down'],
  [['▲', yellow], 'Counter moved in the last 30 seconds'],
  [['STALE', yellow], 'No sample for 10 seconds'],
  ['--', 'No data yet'],
]

function help(width: number, height: number): string[] {
  const inner = width - 4
  const entries = [
    ...keys.map(([key, action]) =>
      row(inner, [cell(key, 14), bold + cyan], action),
    ),
    row(inner),
    ...legend.map(([mark, meaning]) =>
      row(inner, mark, ' '.repeat(14 - (mark === '--' ? 2 : mark[0].length)), [
        meaning,
        muted,
      ]),
    ),
  ]
  return box(
    width,
    height,
    { title: 'HELP', note: [['? or Esc closes', muted]] },
    entries,
  )
}

function header(
  model: DashboardModel,
  status: DashboardStatus,
  width: number,
  now: number,
): string[] {
  const ready = status.shards.filter((s) => s.status === 'ready').length
  const tab = (
    key: string,
    name: string,
    view: DashboardModel['view'],
  ): Span[] =>
    model.view === view
      ? [[` ${key} ${name} `, inverse + bold]]
      : [[` ${key}`, muted], ` ${name} `]
  const filter: Span[] =
    model.searching || model.query
      ? [
          ['  filter ', muted],
          [`/${model.query}${model.searching ? '_' : ''}`, yellow],
        ]
      : []
  return [
    spread(
      width,
      [' ', ['WILDBEAST', bold + cyan], '  ', [status.title, bold]],
      [
        model.paused ? [' PAUSED ', inverse + yellow] : ['● LIVE', green],
        '  ',
        [status.phase.toUpperCase(), bold],
        ['  up ', muted],
        duration(now - status.startedAt),
        ['  shards ', muted],
        [
          `${ready}/${status.shards.length} ready`,
          ready === status.shards.length ? green : yellow,
        ],
        ' ',
      ],
    ),
    spread(
      width,
      [
        ...tab('1', 'Overview', 'overview'),
        ...tab('2', 'Metrics', 'metrics'),
        ...tab('3', 'Logs', 'logs'),
      ],
      [
        ...(model.view === 'logs'
          ? [
              [
                model.errorsOnly ? 'warnings and errors' : 'all levels',
                muted,
              ] as Span,
            ]
          : [
              ['source ', muted] as Span,
              model.source || 'all',
              [`  ${model.series.size} series`, muted] as Span,
            ]),
        ...filter,
        ' ',
      ],
    ),
  ]
}

function footer(model: DashboardModel, width: number): string {
  // Most useful first, because hints that do not fit are left out.
  const hints: [key: string, action: string][] = model.searching
    ? [
        ['Type', 'to filter'],
        ['Enter', 'apply'],
        ['Esc', 'clear'],
      ]
    : [
        ['?', 'help'],
        ['Tab', 'view'],
        ['/', 'search'],
        ...(model.view === 'logs'
          ? ([
              ['↑↓', 'scroll'],
              ['e', model.errorsOnly ? 'all levels' : 'errors only'],
            ] as [string, string][])
          : ([
              ...(model.view === 'metrics' ? [['↑↓', 'select']] : []),
              ['s', 'source'],
            ] as [string, string][])),
        ['Space', model.paused ? 'resume' : 'pause'],
        ['q', 'detach'],
        ['^C', 'stop'],
      ]
  const partial: Span[] = [...model.sources.values()].some(
    (snapshot) => snapshot.errors || snapshot.truncated,
  )
    ? [['(!) Partial metrics ', yellow]]
    : []
  const shown: Span[] = []
  for (const [key, action] of hints) {
    const hint: Span[] = [' ', [key, bold + cyan], [` ${action} `, muted]]
    if (measure([...shown, ...hint, ...partial]) > width) break
    shown.push(...hint)
  }
  return spread(width, shown, partial)
}

/** A complete frame, including clearing leftover lines after terminal resizing. */
export function render(
  model: DashboardModel,
  status: DashboardStatus,
  columns: number,
  rows: number,
  now = Date.now(),
): string {
  now = model.pausedAt ?? now
  const width = Math.max(1, columns - 1)
  const height = Math.max(1, rows)
  const space = height - 3
  const lines = header(model, status, width, now)
  if (width < 50 || height < 16)
    lines.push(row(width, ' Terminal too small. Resize to at least 51 x 16.'))
  else if (model.help) lines.push(...help(width, space))
  else if (model.view === 'overview')
    lines.push(...overview(model, status, width, space, now))
  else if (model.view === 'metrics')
    lines.push(...metricsView(model, width, space, now))
  else lines.push(...logsView(model, width, space))
  const body = lines.slice(0, Math.max(0, height - 1))
  while (body.length < height - 1) body.push('\x1b[K')
  body.push(footer(model, width))
  return `\x1b[H${body.join('\r\n')}\x1b[J`
}
