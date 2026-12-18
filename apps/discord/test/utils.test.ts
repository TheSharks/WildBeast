import { describe, expect, it } from 'vitest'
import { parseDuration } from '../src/utils/duration.mjs'
import { evaluate, MathError } from '../src/utils/math.mjs'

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
