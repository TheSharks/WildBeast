import stringWidth from 'string-width'
import { clean } from './model.js'

export const reset = '\x1b[0m'
export const bold = '\x1b[1m'
export const inverse = '\x1b[7m'
export const muted = '\x1b[90m'
export const red = '\x1b[31m'
export const green = '\x1b[32m'
export const yellow = '\x1b[33m'
export const cyan = '\x1b[36m'

/** Text with an optional SGR style. A bare string is unstyled. */
export type Span = string | readonly [text: string, style: string]

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })
const printableAscii = /^[\x20-\x7e]*$/
const clamp = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(high, value))

/** Clip whole graphemes by terminal cells, including wide glyphs and emoji. */
function clip(text: string, width: number) {
  if (printableAscii.test(text)) {
    const part = text.slice(0, Math.max(0, width))
    return { text: part, cells: part.length, cut: part.length < text.length }
  }
  let result = ''
  let cells = 0
  for (const { segment } of segmenter.segment(clean(text))) {
    const size = stringWidth(segment)
    if (cells + size > width) return { text: result, cells, cut: true }
    result += segment
    cells += size
  }
  return { text: result, cells, cut: false }
}

const textOf = (span: Span) => (typeof span === 'string' ? span : span[0])

export function measure(spans: Span[]): number {
  return spans.reduce((total, span) => total + stringWidth(textOf(span)), 0)
}

/**
 * One line of exactly `width` cells. Spans are clipped, never wrapped, and
 * `base` styles the whole line including the padding.
 */
export function styledRow(
  base: string,
  width: number,
  ...spans: Span[]
): string {
  let out = ''
  let used = 0
  for (const span of spans) {
    const part = clip(textOf(span), width - used)
    const style = base + (typeof span === 'string' ? '' : span[1])
    used += part.cells
    if (part.text) out += style ? `${style}${part.text}${reset}` : part.text
    if (part.cut) break
  }
  const gap = ' '.repeat(Math.max(0, width - used))
  return out + (base && gap ? `${base}${gap}${reset}` : gap)
}

export function row(width: number, ...spans: Span[]): string {
  return styledRow('', width, ...spans)
}

/** A line with `left` at the start and `right` flush against the end. */
export function spread(width: number, left: Span[], right: Span[]): string {
  const rightWidth = clamp(measure(right), 0, Math.max(0, width))
  const gap = rightWidth && rightWidth < width ? 1 : 0
  return (
    row(width - rightWidth - gap, ...left) +
    ' '.repeat(gap) +
    row(rightWidth, ...right)
  )
}

/** Plain text padded or clipped to exactly `width` cells. */
export function cell(
  text: string,
  width: number,
  align: 'left' | 'right' = 'left',
): string {
  const part = clip(text, width)
  const gap = ' '.repeat(Math.max(0, width - part.cells))
  return align === 'right' ? gap + part.text : part.text + gap
}

export interface BoxOptions {
  title: string
  /** Shown at the right end of the top border. */
  note?: Span[]
  /** Draws a scrollbar on the right border when `total` exceeds `size`. */
  scroll?: { start: number; size: number; total: number }
}

/**
 * A bordered panel of exactly `width` by `height` cells. `body` rows must be
 * `width - 4` cells wide. Extra rows are dropped and missing rows are blank.
 */
export function box(
  width: number,
  height: number,
  { title, note = [], scroll }: BoxOptions,
  body: string[],
): string[] {
  if (height < 1) return []
  if (width < 6 || height < 2)
    return Array.from({ length: height }, () => row(width))
  const inner = width - 2
  const heading: Span[] = [['─ ', muted], [title, bold], ' ']
  const ending: Span[] = note.length ? [' ', ...note, [' ─', muted]] : []
  const fits = measure(heading) + measure(ending) + 1 <= inner
  const fill = inner - measure(heading) - (fits ? measure(ending) : 0)
  const rows = height - 2
  const thumb =
    scroll && scroll.total > scroll.size
      ? Math.max(1, Math.round((rows * scroll.size) / scroll.total))
      : 0
  const thumbStart = scroll
    ? Math.round(
        ((rows - thumb) * scroll.start) /
          Math.max(1, scroll.total - scroll.size),
      )
    : 0
  const edge = `${muted}│${reset}`
  return [
    `${muted}╭${reset}${row(
      inner,
      ...heading,
      ['─'.repeat(Math.max(0, fill)), muted],
      ...(fits ? ending : []),
    )}${muted}╮${reset}`,
    ...Array.from({ length: rows }, (_, index) => {
      const onThumb = index >= thumbStart && index < thumbStart + thumb
      return `${edge} ${body[index] ?? row(width - 4)} ${onThumb ? `${cyan}┃${reset}` : edge}`
    }),
    `${muted}╰${'─'.repeat(inner)}╯${reset}`,
  ]
}

/** Joins panels of equal height left to right. */
export function beside(...panels: string[][]): string[] {
  return panels[0].map((_, index) => panels.map((p) => p[index]).join(''))
}

/** Whole-cell sizes proportional to `weights` that add up to `total`. */
export function split(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0)
  const sizes = weights.map((weight) => Math.floor((total * weight) / sum))
  let spare = total - sizes.reduce((a, b) => a + b, 0)
  for (let index = 0; spare > 0; index = (index + 1) % sizes.length, spare--)
    sizes[index]++
  return sizes
}

const blocks = '▁▂▃▄▅▆▇█'

/**
 * A bar chart `height` rows tall, scaled between the minimum and maximum of
 * the values shown. Values take one column each, newest last. When `width`
 * exceeds `slots`, the columns stretch so that `slots` values fill the width.
 */
export function chart(
  values: number[],
  width: number,
  height: number,
  slots = width,
): string[] {
  const capacity = Math.max(0, Math.min(width, slots))
  const shown = capacity ? values.slice(-capacity) : []
  const min = Math.min(...shown)
  const max = Math.max(...shown)
  const levels = shown.map((value) =>
    max === min
      ? 1
      : 1 + Math.round(((value - min) / (max - min)) * (height * 8 - 1)),
  )
  const columns = Array.from({ length: Math.max(0, width) }, (_, column) =>
    Math.floor((column * capacity) / width),
  ).filter((index) => index < shown.length)
  return Array.from({ length: height }, (_, index) => {
    const floor = (height - 1 - index) * 8
    return columns
      .map((column) =>
        levels[column] > floor
          ? blocks[Math.min(8, levels[column] - floor) - 1]
          : ' ',
      )
      .join('')
  })
}

export function sparkline(values: number[]): string {
  return chart(values, values.length, 1)[0]
}

/** A horizontal bar with eighth-cell precision, padded to `width`. */
export function bar(fraction: number, width: number): string {
  const eighths = Math.round(clamp(fraction, 0, 1) * width * 8)
  const partial = eighths % 8
  return (
    '█'.repeat(Math.floor(eighths / 8)) +
    (partial ? '▏▎▍▌▋▊▉'[partial - 1] : '')
  ).padEnd(width)
}

export function format(value: number | undefined, unit = ''): string {
  if (value === undefined || !Number.isFinite(value)) return '--'
  if (unit === 'By' || unit === 'bytes') {
    if (Math.abs(value) >= 1_073_741_824)
      return `${(value / 1_073_741_824).toFixed(2)} GiB`
    if (Math.abs(value) >= 1_048_576)
      return `${(value / 1_048_576).toFixed(1)} MiB`
    return `${(value / 1_024).toFixed(1)} KiB`
  }
  if (unit === 's')
    return value < 1
      ? `${(value * 1_000).toFixed(1)} ms`
      : `${value.toFixed(2)} s`
  return `${new Intl.NumberFormat('en', { maximumFractionDigits: 2, notation: Math.abs(value) >= 1e6 ? 'compact' : 'standard' }).format(value)}${unit ? ` ${unit}` : ''}`
}

/** A short form for narrow columns, such as 12.3K. */
export function compact(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '--'
  return new Intl.NumberFormat('en', {
    maximumSignificantDigits: 3,
    notation: 'compact',
  }).format(value)
}

export function duration(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1_000))
  const minutes = Math.floor(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const two = (value: number) => String(value).padStart(2, '0')
  if (minutes < 1) return `${seconds}s`
  if (hours < 1) return `${minutes}m ${two(seconds % 60)}s`
  if (hours < 24) return `${hours}h ${two(minutes % 60)}m`
  return `${Math.floor(hours / 24)}d ${two(hours % 24)}h`
}
