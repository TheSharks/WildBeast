import { DURATION_SECONDS_BOUNDARIES } from '@thesharks/analytics'
import type { IIdentifyThrottler } from 'discord.js'
import { meter } from '../telemetry/meter.mjs'
import { type SlotStore, takeFleetSlot } from './fleetSlot.mjs'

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

export type IdentifyLockStore = SlotStore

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
    await takeFleetSlot(this.redis, key, this.windowMillis, signal, {
      holder: String(shardId),
      // Only an abort may reject. Any other rejection leads to an IDENTIFY.
      onRedisError: (error) =>
        this.onWarn(
          `Identify lock ${key}: Redis command failed (${error instanceof Error ? error.message : String(error)}); the shard retries and does not identify until Redis answers`,
        ),
    })
    identifyCounter.add(1, labels)
    identifyWait.record((Date.now() - startedAt) / 1000, labels)
  }
}
