import { describe, expect, it } from 'vitest'
import {
  type IdentifyLockStore,
  RedisIdentifyThrottler,
} from '../src/sharding/identifyThrottler.mjs'
import { identifyKeyPrefix } from '../src/sharding/keys.mjs'

class FakeLockStore implements IdentifyLockStore {
  private readonly locks = new Map<
    string,
    { value: string; expiresAt: number }
  >()

  public async set(
    key: string,
    value: string,
    _px: 'PX',
    milliseconds: number,
    _nx: 'NX',
  ): Promise<'OK' | null> {
    const existing = this.locks.get(key)
    if (existing && existing.expiresAt > Date.now()) {
      return null
    }
    this.locks.set(key, { value, expiresAt: Date.now() + milliseconds })
    return 'OK'
  }

  public async pttl(key: string): Promise<number> {
    const existing = this.locks.get(key)
    if (!existing) {
      return -2
    }
    const remaining = existing.expiresAt - Date.now()
    return remaining > 0 ? remaining : -2
  }

  public holder(key: string): string | undefined {
    const existing = this.locks.get(key)
    if (!existing || existing.expiresAt <= Date.now()) {
      return undefined
    }
    return existing.value
  }
}

const WINDOW = 80
const keyPrefix = 'wildbeast:identify'

const ignoreWarning = (_message: string) => undefined

describe('RedisIdentifyThrottler', () => {
  it('lets shards in different buckets identify concurrently', async () => {
    const store = new FakeLockStore()
    const throttler = new RedisIdentifyThrottler(store, 2, WINDOW, {
      keyPrefix,
    })

    const started = Date.now()
    await Promise.all([
      throttler.waitForIdentify(0, new AbortController().signal),
      throttler.waitForIdentify(1, new AbortController().signal),
    ])

    expect(Date.now() - started).toBeLessThan(WINDOW)
    expect(store.holder('wildbeast:identify:0')).toBe('0')
    expect(store.holder('wildbeast:identify:1')).toBe('1')
  })

  it('serializes shards in the same bucket by the identify window', async () => {
    const store = new FakeLockStore()
    const throttler = new RedisIdentifyThrottler(store, 1, WINDOW, {
      keyPrefix,
    })

    const started = Date.now()
    await throttler.waitForIdentify(0, new AbortController().signal)
    expect(Date.now() - started).toBeLessThan(WINDOW)

    await throttler.waitForIdentify(1, new AbortController().signal)
    // The second identify must have waited out the first one's window.
    expect(Date.now() - started).toBeGreaterThanOrEqual(WINDOW)
  })

  it('applies the max_concurrency modulo for bucket assignment', async () => {
    const store = new FakeLockStore()
    const throttler = new RedisIdentifyThrottler(store, 4, WINDOW, {
      keyPrefix,
    })

    await throttler.waitForIdentify(6, new AbortController().signal)
    expect(store.holder('wildbeast:identify:2')).toBe('6')
  })

  it('rejects when aborted before acquiring', async () => {
    const store = new FakeLockStore()
    const throttler = new RedisIdentifyThrottler(store, 1, WINDOW, {
      keyPrefix,
    })

    // Occupy the bucket, then abort a queued waiter.
    await throttler.waitForIdentify(0, new AbortController().signal)

    const controller = new AbortController()
    const waiting = throttler.waitForIdentify(1, controller.signal)
    controller.abort()

    await expect(waiting).rejects.toThrow()
  })

  it('rejects immediately when the signal is already aborted', async () => {
    const store = new FakeLockStore()
    const throttler = new RedisIdentifyThrottler(store, 1, WINDOW, {
      keyPrefix,
    })

    await expect(
      throttler.waitForIdentify(0, AbortSignal.abort()),
    ).rejects.toThrow()
    expect(store.holder('wildbeast:identify:0')).toBeUndefined()
  })

  it('retries at once when the lock expires between SET and PTTL', async () => {
    const store = new FakeLockStore()
    let setCalls = 0
    const racing: IdentifyLockStore = {
      set: async (...args) => {
        setCalls += 1
        // The first SET loses to a holder whose lock then expires.
        return setCalls === 1 ? null : store.set(...args)
      },
      pttl: async () => -2,
    }
    const throttler = new RedisIdentifyThrottler(racing, 1, 5_000, {
      keyPrefix,
    })

    const started = Date.now()
    await throttler.waitForIdentify(0, new AbortController().signal)

    expect(Date.now() - started).toBeLessThan(1_000)
    expect(setCalls).toBe(2)
    expect(store.holder('wildbeast:identify:0')).toBe('0')
  })

  // @discordjs/ws identifies after any rejection whose signal is not aborted,
  // so a Redis error must be retried, never thrown.
  it('retries a failed SET and resolves once Redis answers', async () => {
    const store = new FakeLockStore()
    let failures = 2
    const flaky: IdentifyLockStore = {
      set: async (...args) => {
        if (failures > 0) {
          failures -= 1
          throw new Error('Reached the max retries per request limit')
        }
        return store.set(...args)
      },
      pttl: (key) => store.pttl(key),
    }
    const warnings: string[] = []
    const throttler = new RedisIdentifyThrottler(flaky, 1, WINDOW, {
      keyPrefix,
      onWarn: (message) => warnings.push(message),
    })

    await throttler.waitForIdentify(0, new AbortController().signal)

    expect(store.holder('wildbeast:identify:0')).toBe('0')
    // Two failures, one warning.
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/max retries per request/)
  })

  it('retries a failed PTTL and resolves once the lock is free', async () => {
    const store = new FakeLockStore()
    await store.set('wildbeast:identify:0', 'other', 'PX', WINDOW, 'NX')
    let pttlFailures = 1
    const flaky: IdentifyLockStore = {
      set: (...args) => store.set(...args),
      pttl: async (key) => {
        if (pttlFailures > 0) {
          pttlFailures -= 1
          throw new Error('Command timed out')
        }
        return store.pttl(key)
      },
    }
    const throttler = new RedisIdentifyThrottler(flaky, 1, WINDOW, {
      keyPrefix,
      onWarn: ignoreWarning,
    })

    await throttler.waitForIdentify(1, new AbortController().signal)

    expect(pttlFailures).toBe(0)
    expect(store.holder('wildbeast:identify:0')).toBe('1')
  })

  it('rejects with the abort reason when aborted during a Redis outage', async () => {
    let setCalls = 0
    const down: IdentifyLockStore = {
      set: async () => {
        setCalls += 1
        throw new Error('Connection is closed.')
      },
      pttl: async () => {
        throw new Error('Connection is closed.')
      },
    }
    const throttler = new RedisIdentifyThrottler(down, 1, WINDOW, {
      keyPrefix,
      onWarn: ignoreWarning,
    })

    const controller = new AbortController()
    const reason = new Error('shard closed')
    const waiting = throttler.waitForIdentify(0, controller.signal)
    setTimeout(() => controller.abort(reason), 100)

    await expect(waiting).rejects.toBe(reason)
    expect(setCalls).toBe(1)
  })

  it('rejects when the signal aborts while SET is in flight, even if SET succeeds', async () => {
    const setReply = Promise.withResolvers<'OK'>()
    const slow: IdentifyLockStore = {
      set: () => setReply.promise,
      pttl: async () => -2,
    }
    const throttler = new RedisIdentifyThrottler(slow, 1, WINDOW, { keyPrefix })

    const controller = new AbortController()
    const waiting = throttler.waitForIdentify(0, controller.signal)
    controller.abort()
    setReply.resolve('OK')

    await expect(waiting).rejects.toBe(controller.signal.reason)
  })

  it('namespaces identify keys per token hash', () => {
    const a = identifyKeyPrefix('token-a')
    const b = identifyKeyPrefix('token-b')
    expect(a).not.toBe(b)
    expect(a).not.toContain('token-a')
    expect(a).toMatch(/^wildbeast:[0-9a-f]{12}:identify$/)

    expect(a).toBe('wildbeast:a70bf50e531c:identify')
  })

  it('isolates locks by keyPrefix', async () => {
    const store = new FakeLockStore()
    const throttler = new RedisIdentifyThrottler(store, 1, WINDOW, {
      keyPrefix: 'wildbeast:abc123:identify',
    })

    await throttler.waitForIdentify(0, new AbortController().signal)
    expect(store.holder('wildbeast:abc123:identify:0')).toBe('0')
    expect(store.holder('wildbeast:identify:0')).toBeUndefined()
  })
})
