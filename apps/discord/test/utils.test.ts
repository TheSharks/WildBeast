import { describe, expect, it } from 'vitest'
import { parseDuration } from '../src/utils/duration.mjs'
import { evaluate, MathError } from '../src/utils/math.mjs'
import { dateInZone, zonedTimeToEpoch } from '../src/utils/time.mjs'

describe('parseDuration', () => {
  it.each([
    ['90m', 90 * 60_000],
    ['1h30m', 90 * 60_000],
    ['2 days, 4 hours', 52 * 3_600_000],
    ['1 week and 1 day', 8 * 86_400_000],
    ['1.5h', 90 * 60_000],
    ['45 SECONDS', 45_000],
  ])('reads %s', (input, expected) => {
    expect(parseDuration(input)).toBe(expected)
  })

  it.each(['', 'soon', '10', '10 parsecs', '5m later', 'm5'])(
    'rejects %j',
    (input) => {
      expect(parseDuration(input)).toBeUndefined()
    },
  )
})

describe('evaluate', () => {
  it.each([
    ['1 + 2 * 3', 7],
    ['(1 + 2) * 3', 9],
    ['2 ^ 3 ^ 2', 512],
    ['-2 ^ 2', -4],
    ['2 ^ -1', 0.5],
    ['2 ** 10', 1024],
    ['10 % 4', 2],
    ['sqrt(16) + abs(-3)', 7],
    ['max(1, 5, 3)', 5],
    ['2 * pi', 2 * Math.PI],
    ['1e3 / 4', 250],
    ['.5 + .5', 1],
    ['6 ÷ 3 × 2', 4],
  ])('evaluates %s', (input, expected) => {
    expect(evaluate(input)).toBeCloseTo(expected, 10)
  })

  it.each([
    ['1 +', 'syntax'],
    ['(1 + 2', 'syntax'],
    ['1 2', 'syntax'],
    ['(1, 2)', 'syntax'],
    ['2 $ 3', 'syntax'],
    ['', 'syntax'],
    ['foo(1)', 'unknown'],
    ['x + 1', 'unknown'],
    ['process.exit()', 'syntax'],
    [`${'('.repeat(100)}1${')'.repeat(100)}`, 'depth'],
  ])('rejects %j as %s', (input, reason) => {
    expect(() => evaluate(input)).toThrowError(MathError)
    try {
      evaluate(input)
    } catch (error) {
      expect((error as MathError).reason).toBe(reason)
    }
  })
})

describe('time zones', () => {
  it('converts a wall clock time across a daylight saving boundary', () => {
    const time = { hour: 12, minute: 0, second: 0 }
    // Amsterdam is UTC+1 in winter and UTC+2 in summer.
    expect(
      zonedTimeToEpoch(
        { year: 2026, month: 1, day: 15, ...time },
        'Europe/Amsterdam',
      ),
    ).toBe(Date.UTC(2026, 0, 15, 11))
    expect(
      zonedTimeToEpoch(
        { year: 2026, month: 7, day: 15, ...time },
        'Europe/Amsterdam',
      ),
    ).toBe(Date.UTC(2026, 6, 15, 10))
    expect(
      zonedTimeToEpoch({ year: 2026, month: 7, day: 15, ...time }, 'UTC'),
    ).toBe(Date.UTC(2026, 6, 15, 12))
  })

  it('moves a skipped time forward and takes the first of a repeated time', () => {
    const at = (month: number, day: number, hour: number, zone: string) =>
      zonedTimeToEpoch(
        { year: 2026, month, day, hour, minute: 30, second: 0 },
        zone,
      )
    // 02:30 doesn't exist on these days: both become 03:30 summer time.
    expect(at(3, 8, 2, 'America/New_York')).toBe(Date.UTC(2026, 2, 8, 7, 30))
    expect(at(3, 29, 2, 'Europe/Amsterdam')).toBe(Date.UTC(2026, 2, 29, 1, 30))
    // 01:30 and 02:30 happen twice on these days.
    expect(at(11, 1, 1, 'America/New_York')).toBe(Date.UTC(2026, 10, 1, 5, 30))
    expect(at(10, 25, 2, 'Europe/Amsterdam')).toBe(Date.UTC(2026, 9, 25, 0, 30))
  })

  it('converts the hours next to a clock change', () => {
    // 2026-03-29: Amsterdam jumps from 02:00 to 03:00.
    expect(
      zonedTimeToEpoch(
        { year: 2026, month: 3, day: 29, hour: 1, minute: 30, second: 0 },
        'Europe/Amsterdam',
      ),
    ).toBe(Date.UTC(2026, 2, 29, 0, 30))
    expect(
      zonedTimeToEpoch(
        { year: 2026, month: 3, day: 29, hour: 3, minute: 30, second: 0 },
        'Europe/Amsterdam',
      ),
    ).toBe(Date.UTC(2026, 2, 29, 1, 30))
  })

  it('reads the calendar date a zone shows', () => {
    const instant = Date.UTC(2026, 0, 1, 2)
    expect(dateInZone(instant, 'America/New_York')).toEqual({
      year: 2025,
      month: 12,
      day: 31,
    })
    expect(dateInZone(instant, 'Asia/Tokyo')).toEqual({
      year: 2026,
      month: 1,
      day: 1,
    })
  })
})
