/** Every IANA zone the runtime knows, plus UTC, which the list leaves out. */
export const TIME_ZONES: readonly string[] = [
  'UTC',
  ...Intl.supportedValuesOf('timeZone'),
]

export function isTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** How far `zone` is ahead of UTC at `instant`, in milliseconds. */
function zoneOffset(instant: number, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(instant)
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((candidate) => candidate.type === type)?.value)
  const wall = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  )
  return wall - Math.floor(instant / 1_000) * 1_000
}

const DAY_MILLIS = 86_400_000

export interface WallTime {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

/**
 * The instant a wall clock in `zone` shows `time`, as epoch milliseconds.
 * A time skipped by a clock change resolves to the same time after the
 * gap, so 02:30 becomes 03:30. A repeated time resolves to its first
 * occurrence.
 */
export function zonedTimeToEpoch(time: WallTime, zone: string): number {
  const wall = Date.UTC(
    time.year,
    time.month - 1,
    time.day,
    time.hour,
    time.minute,
    time.second,
  )
  // The offsets a day either side are the ones before and after any clock
  // change near this time. An instant is right when the zone has, at that
  // instant, the offset it was computed with.
  const before = wall - zoneOffset(wall - DAY_MILLIS, zone)
  const after = wall - zoneOffset(wall + DAY_MILLIS, zone)
  if (before === after) return before
  const valid = [before, after].filter(
    (instant) => instant + zoneOffset(instant, zone) === wall,
  )
  // A repeated time has two valid instants and a skipped time has none.
  return valid.length > 0 ? Math.min(...valid) : Math.max(before, after)
}

/** The wall clock date `zone` shows at `instant`. */
export function dateInZone(
  instant: number,
  zone: string,
): Pick<WallTime, 'year' | 'month' | 'day'> {
  const shifted = new Date(instant + zoneOffset(instant, zone))
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  }
}
