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
  return Temporal.PlainDateTime.from(time).toZonedDateTime(zone)
    .epochMilliseconds
}

/** The wall clock date `zone` shows at `instant`. */
export function dateInZone(
  instant: number,
  zone: string,
): Pick<WallTime, 'year' | 'month' | 'day'> {
  const { year, month, day } =
    Temporal.Instant.fromEpochMilliseconds(instant).toZonedDateTimeISO(zone)
  return { year, month, day }
}
