import {
  box,
  cell,
  green,
  inverse,
  muted,
  red,
  row,
  type Span,
  yellow,
} from './draw.js'
import type { DashboardModel, LogLine } from './model.js'

// The bot's logger starts each line with its own timestamp and level. The row
// already shows both, so the prefix is dropped to leave room for the message.
const loggerPrefix = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} - (\w+)\s+- /

function highlight(text: string, query: string, style: string): Span[] {
  const haystack = text.toLowerCase()
  const needle = query.toLowerCase()
  // Lowercasing can change a string's length, which would shift the offsets.
  if (!needle || haystack.length !== text.length) return [[text, style]]
  const spans: Span[] = []
  let from = 0
  for (
    let at = haystack.indexOf(needle);
    at >= 0;
    at = haystack.indexOf(needle, from)
  ) {
    spans.push(
      [text.slice(from, at), style],
      [text.slice(at, at + needle.length), inverse + style],
    )
    from = at + needle.length
  }
  return [...spans, [text.slice(from), style]]
}

export function logRow(log: LogLine, width: number, query = ''): string {
  const prefix = loggerPrefix.exec(log.text)
  const color = log.level === 'error' ? red : log.level === 'warn' ? yellow : ''
  return row(
    width,
    [new Date(log.time).toTimeString().slice(0, 8), muted],
    ' ',
    ['▎', color || muted],
    [cell(prefix?.[1] ?? '', 5), color || muted],
    ' ',
    ...highlight(
      prefix ? log.text.slice(prefix[0].length) : log.text,
      query,
      color,
    ),
  )
}

export function logsView(
  model: DashboardModel,
  width: number,
  height: number,
): string[] {
  const logs = model.filteredLogs()
  const count = Math.max(1, height - 2)
  model.logOffset = Math.min(model.logOffset, Math.max(0, logs.length - 1))
  const end = logs.length - model.logOffset
  const start = Math.max(0, end - count)
  const warnings = logs.filter((log) => log.level === 'warn').length
  const errors = logs.filter((log) => log.level === 'error').length
  return box(
    width,
    height,
    {
      title: 'LOGS',
      note: [
        [`${logs.length} of ${model.logs.length} lines`, muted],
        [' · ', muted],
        [`${warnings} warn`, warnings ? yellow : muted],
        [' · ', muted],
        [`${errors} error`, errors ? red : muted],
        [' · ', muted],
        model.logOffset
          ? [`${model.logOffset} behind live`, yellow]
          : ['following live', green],
      ],
      scroll: { start, size: count, total: logs.length },
    },
    logs.length
      ? logs.slice(start, end).map((log) => logRow(log, width - 4, model.query))
      : [row(width - 4, ['No matching log lines.', muted])],
  )
}
