import { setTimeout as sleep } from 'node:timers/promises'

// Delay before retrying a failed Redis command.
const LOCK_RETRY_MILLIS = 1_000

// Minimal Redis surface for testability.
export interface SlotStore {
  set(
    key: string,
    value: string,
    millisecondsToken: 'PX',
    milliseconds: number,
    nx: 'NX',
  ): Promise<'OK' | null>
  pttl(key: string): Promise<number>
}

const jitter = () => Math.floor(Math.random() * 250)

// Rejects with `signal.reason`, as `signal.throwIfAborted()` does. `sleep`
// rejects only on abort.
const pause = (millis: number, signal: AbortSignal) =>
  sleep(millis, undefined, { signal }).catch(() => signal.throwIfAborted())

/**
 * Resolves once this caller holds `key`, which the whole fleet can take once
 * per `windowMillis`. Lock expiry is the spacing; the lock is never released
 * early.
 *
 * Rejects only once `signal` has aborted. A failed Redis command is retried,
 * and `onRedisError` hears about the first one. The signal is checked after
 * every await, so a caller that gave up never leaves holding the lock.
 */
export async function takeFleetSlot(
  redis: SlotStore,
  key: string,
  windowMillis: number,
  signal: AbortSignal,
  options: { holder?: string; onRedisError?: (error: unknown) => void } = {},
): Promise<void> {
  let reported = false

  for (;;) {
    signal.throwIfAborted()

    let remaining: number
    try {
      const acquired = await redis.set(
        key,
        options.holder ?? '1',
        'PX',
        windowMillis,
        'NX',
      )
      // The caller may have given up while SET was in flight.
      signal.throwIfAborted()
      if (acquired === 'OK') return
      remaining = await redis.pttl(key)
    } catch (error) {
      // Only an abort may reject.
      signal.throwIfAborted()
      if (!reported) {
        reported = true
        options.onRedisError?.(error)
      }
      await pause(LOCK_RETRY_MILLIS + jitter(), signal)
      continue
    }

    // Wait out the holder's window; jitter avoids a stampede. -2 means the
    // lock expired after SET NX failed, so retry at once.
    await pause(Math.max(remaining, 0) + jitter(), signal)
  }
}
