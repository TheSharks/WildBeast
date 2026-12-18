const SECOND = 1_000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const UNITS: Record<string, number> = {
  s: SECOND,
  sec: SECOND,
  secs: SECOND,
  second: SECOND,
  seconds: SECOND,
  m: MINUTE,
  min: MINUTE,
  mins: MINUTE,
  minute: MINUTE,
  minutes: MINUTE,
  h: HOUR,
  hr: HOUR,
  hrs: HOUR,
  hour: HOUR,
  hours: HOUR,
  d: DAY,
  day: DAY,
  days: DAY,
  w: 7 * DAY,
  week: 7 * DAY,
  weeks: 7 * DAY,
  mo: 30 * DAY,
  month: 30 * DAY,
  months: 30 * DAY,
  y: 365 * DAY,
  year: 365 * DAY,
  years: 365 * DAY,
}

const PART = /(\d+(?:\.\d+)?)\s*([a-z]+)/gy
const FILLER = /[\s,]+|\band\b/gy

/**
 * Milliseconds in a duration such as `90m`, `1h30m` or `2 days, 4 hours`.
 * Undefined when any part of the text is not a number followed by a unit.
 */
export function parseDuration(input: string): number | undefined {
  const text = input.trim().toLowerCase()
  let total = 0
  let position = 0
  let parts = 0
  while (position < text.length) {
    FILLER.lastIndex = position
    if (FILLER.exec(text)) {
      position = FILLER.lastIndex
      continue
    }
    PART.lastIndex = position
    const match = PART.exec(text)
    const unit = match ? UNITS[match[2]] : undefined
    if (!match || unit === undefined) return undefined
    total += Number(match[1]) * unit
    position = PART.lastIndex
    parts += 1
  }
  return parts > 0 && Number.isFinite(total) ? Math.round(total) : undefined
}
