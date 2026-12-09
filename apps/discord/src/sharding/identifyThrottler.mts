import { setTimeout as sleep } from 'node:timers/promises'
import { DURATION_SECONDS_BOUNDARIES } from '@thesharks/analytics'
import type { IIdentifyThrottler } from 'discord.js'
import { meter } from '../telemetry/meter.mjs'

const identifyCounter = meter.createCounter('discord_identifies_total', {
  description: 'Gateway identifies performed, by rate limit bucket',
})
const identifyWait = meter.createHistogram('discord_identify_wait_seconds', {
  description: 'Time spent waiting for the global identify rate limit',
  unit: 's',
  advice: { explicitBucketBoundaries: DURATION_SECONDS_BOUNDARIES },
})

// 5s identify spacing per bucket plus margin for clock drift.
export const IDENTIFY_WINDOW_MILLIS = 5_500

// Delay before retrying a failed Redis command.
const LOCK_RETRY_MILLIS = 1_000

// Minimal Redis surface for testability.
export interface IdentifyLockStore {
  set(
    key: string,
    value: string,
    millisecondsToken: 'PX',
    milliseconds: number,
    nx: 'NX',
  ): Promise<'OK' | null>
  pttl(key: string): Promise<number>
}

export interface IdentifyThrottlerOptions {
  /** Lock prefix; bots sharing Redis need distinct prefixes or they throttle each other. */
  keyPrefix: string
  /** Sink for Redis errors; defaults to console.warn. */
  onWarn?: (message: string) => void
}

/**
 * Fleet-wide identify pacing per bucket; lock expiry is the spacing, never
 * released early.
 *
 * `waitForIdentify` rejects only once `signal` has aborted: `@discordjs/ws`
 * identifies after any other rejection too, so Redis errors are retried. The
 * signal is checked after every await, so a lock taken for a closed socket
 * expires unused instead of leading to an IDENTIFY.
 */
export class RedisIdentifyThrottler implements IIdentifyThrottler {
  private readonly keyPrefix: string
  private readonly onWarn: (message: string) => void

  public constructor(
    private readonly redis: IdentifyLockStore,
    private readonly maxConcurrency: number,
    private readonly windowMillis: number,
    options: IdentifyThrottlerOptions,
  ) {
    this.keyPrefix = options.keyPrefix
    this.onWarn = options.onWarn ?? ((message) => console.warn(message))
  }

  public async waitForIdentify(
    shardId: number,
    signal: AbortSignal,
  ): Promise<void> {
    const bucket = shardId % this.maxConcurrency
    const key = `${this.keyPrefix}:${bucket}`
    const labels = { bucket: String(bucket) }
    const startedAt = Date.now()
    let warned = false

    for (;;) {
      signal.throwIfAborted()

      let remaining: number
      try {
        const acquired = await this.redis.set(
          key,
          String(shardId),
          'PX',
          this.windowMillis,
          'NX',
        )
        // The socket may have closed while SET was in flight.
        signal.throwIfAborted()
        if (acquired === 'OK') {
          identifyCounter.add(1, labels)
          identifyWait.record((Date.now() - startedAt) / 1000, labels)
          return
        }
        remaining = await this.redis.pttl(key)
      } catch (error) {
        // Only an abort may reject. Any other rejection leads to an IDENTIFY.
        signal.throwIfAborted()
        if (!warned) {
          warned = true
          this.onWarn(
            `Identify lock ${key}: Redis command failed (${error instanceof Error ? error.message : String(error)}); the shard retries and does not identify until Redis answers`,
          )
        }
        await pause(LOCK_RETRY_MILLIS + jitter(), signal)
        continue
      }

      // Wait out the holder's window; jitter avoids a stampede. -2 means the
      // lock expired after SET NX failed, so retry at once.
      await pause(Math.max(remaining, 0) + jitter(), signal)
    }
  }
}

const jitter = () => Math.floor(Math.random() * 250)

// Rejects with `signal.reason`, as `signal.throwIfAborted()` does. `sleep`
// rejects only on abort.
const pause = (millis: number, signal: AbortSignal) =>
  sleep(millis, undefined, { signal }).catch(() => signal.throwIfAborted())
