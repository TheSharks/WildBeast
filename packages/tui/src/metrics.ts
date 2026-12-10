import {
  beside,
  box,
  cell,
  chart,
  cyan,
  format,
  inverse,
  muted,
  row,
  type Span,
  sparkline,
  styledRow,
  yellow,
} from './draw.js'
import { type DashboardModel, labels, type Series } from './model.js'

const clamp = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(high, value))

const current = (point: Series) =>
  format(
    point.kind === 'histogram' && !point.count ? undefined : point.value,
    point.unit,
  )

function detail(
  point: Series,
  width: number,
  height: number,
  now: number,
): string[] {
  const inner = width - 4
  const rows = height - 2
  const age = now - point.updatedAt
  const show = (value: number) =>
    point.kind === 'counter' ? `${format(value)}/s` : format(value, point.unit)
  const low = Math.min(...point.history)
  const high = Math.max(...point.history)
  const plot = (size: number, lines: number) => {
    const axis = Math.max(show(low).length, show(high).length)
    const room = size - axis - 2
    return chart(point.history, room, lines, 60).map((line, index) => {
      const label =
        index === 0 ? show(high) : index === lines - 1 ? show(low) : ''
      return row(
        size,
        [cell(label, axis, 'right'), muted],
        [label ? ' ┤' : ' │', muted],
        [line, cyan],
      )
    })
  }
  const stats: [string, Span][] =
    point.kind === 'counter'
      ? [
          ['Total', format(point.value)],
          ['Rate', `${format(point.rate)}/s`],
        ]
      : point.kind === 'histogram'
        ? [
            ['Count', format(point.count)],
            ['Mean', current(point)],
            ['Min', format(point.min, point.unit)],
            ['Max', format(point.max, point.unit)],
          ]
        : [
            ['Value', current(point)],
            ['Low', format(low, point.unit)],
            ['High', format(high, point.unit)],
          ]
  const updated: Span =
    age >= 10_000
      ? ['STALE', yellow]
      : `${Math.max(0, Math.floor(age / 1_000))}s ago`
  const caption = `Trend: ${point.kind === 'counter' ? 'per-second rate' : point.kind === 'histogram' ? 'cumulative mean' : 'value'}, last ${point.history.length} samples, auto-scaled`
  const title = { title: point.name, note: [[point.kind, muted]] as Span[] }
  if (inner < 90)
    return box(width, height, title, [
      row(inner, [point.description, muted]),
      row(
        inner,
        `${point.source} · ${point.meter} · ${labels(point.attributes) || 'no labels'}`,
      ),
      row(
        inner,
        ...stats.flatMap(([name, value]): Span[] => [
          [`${name} `, muted],
          value,
          '   ',
        ]),
        ['Updated ', muted],
        updated,
      ),
      ...plot(inner, rows - 4),
      row(inner, [caption, muted]),
    ])
  const factsWidth = clamp(Math.floor(inner * 0.34), 30, 46)
  const plotWidth = inner - factsWidth - 2
  const attributes = Object.entries(point.attributes).sort(([a], [b]) =>
    a.localeCompare(b),
  )
  const facts: [string, Span][] = [
    ...stats,
    ['Updated', updated],
    ['Source', point.source],
    ['Meter', point.meter],
    ...(point.unit ? ([['Unit', point.unit]] as [string, Span][]) : []),
    ...(attributes.length
      ? attributes.map(([key, value], index): [string, Span] => [
          index ? '' : 'Labels',
          `${key}=${String(value)}`,
        ])
      : ([['Labels', ['none', muted]]] as [string, Span][])),
  ]
  return box(
    width,
    height,
    title,
    beside(
      [
        row(plotWidth, [point.description, muted]),
        ...plot(plotWidth, rows - 2),
        row(plotWidth, [caption, muted]),
      ],
      Array.from({ length: rows }, (_, index) =>
        row(
          factsWidth + 2,
          '  ',
          [cell(facts[index]?.[0] ?? '', 9), muted],
          facts[index]?.[1] ?? '',
        ),
      ),
    ),
  )
}

export function metricsView(
  model: DashboardModel,
  width: number,
  height: number,
  now: number,
): string[] {
  const points = model.metrics()
  model.selected = clamp(model.selected, 0, Math.max(0, points.length - 1))
  const selected = points.at(model.selected)
  const inner = width - 4
  if (!selected)
    return box(
      width,
      height,
      { title: 'METRICS', note: [['0 series', muted]] },
      [
        row(inner, [
          'No matching samples yet. Clear the / filter or wait for collection.',
          muted,
        ]),
      ],
    )
  const detailHeight = clamp(Math.floor(height * 0.42), 8, 16)
  const tableHeight = height - detailHeight
  const count = Math.max(1, tableHeight - 3)
  const start = clamp(
    model.selected - Math.floor(count / 2),
    0,
    Math.max(0, points.length - count),
  )
  // Marker, source and value always show. Labels, rate and trend join in
  // that order as the terminal widens, and labels take whatever is left.
  let nameWidth = clamp(
    Math.max(...points.map((point) => point.name.length)),
    16,
    Math.min(44, inner - 26),
  )
  let slack = inner - 25 - nameWidth
  const optional = [13, 10, 13].map((size) => {
    const fits = slack >= size
    if (fits) slack -= size
    return fits
  })
  const [showLabels, showRate, showTrend] = optional
  const labelsWidth = Math.min(
    12 + slack,
    Math.max(12, ...points.map((point) => labels(point.attributes).length)),
  )
  if (showLabels) slack -= labelsWidth - 12
  else nameWidth += slack
  const trendWidth = Math.min(60, 12 + (showLabels ? slack : 0))
  const line = (
    base: string,
    dim: string,
    cells: Record<
      'mark' | 'name' | 'labels' | 'source' | 'value' | 'rate' | 'trend',
      string
    >,
  ) =>
    styledRow(
      base,
      inner,
      [`${cells.mark} `, dim],
      [cell(cells.name, nameWidth), dim],
      ...(showLabels
        ? [' ', [cell(cells.labels, labelsWidth), base ? '' : muted] as Span]
        : []),
      ' ',
      [cell(cells.source, 9), dim],
      ' ',
      [cell(cells.value, 12, 'right'), dim],
      ...(showRate ? [' ', [cell(cells.rate, 9, 'right'), dim] as Span] : []),
      ...(showTrend
        ? [' ', [cells.trend, base ? '' : dim || cyan] as Span]
        : []),
    )
  return [
    ...box(
      width,
      tableHeight,
      {
        title: 'METRICS',
        note: [
          [
            `${model.selected + 1} of ${points.length}${points.length === model.series.size ? '' : ` matching, ${model.series.size} total`}`,
            muted,
          ],
        ],
        scroll: { start, size: count, total: points.length },
      },
      [
        line('', muted, {
          mark: ' ',
          name: 'NAME',
          labels: 'LABELS',
          source: 'SOURCE',
          value: 'VALUE',
          rate: 'RATE',
          trend: 'TREND',
        }),
        ...points.slice(start, start + count).map((point) =>
          line(
            point === selected ? inverse : '',
            point !== selected && now - point.updatedAt >= 10_000 ? muted : '',
            {
              mark: point === selected ? '›' : ' ',
              name: point.name,
              labels: labels(point.attributes),
              source: point.source,
              value: current(point),
              rate: point.kind === 'counter' ? `${format(point.rate)}/s` : '',
              trend: sparkline(point.history.slice(-trendWidth)),
            },
          ),
        ),
      ],
    ),
    ...detail(selected, width, detailHeight, now),
  ]
}
