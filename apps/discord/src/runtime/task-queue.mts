import { hash } from 'node:crypto'
import type { AppConfig } from './config.mjs'

/** Stable across restarts and shard moves, separate across bots and shard totals. */
export function taskQueueName(
  config: Pick<AppConfig, 'identifyKeyPrefix' | 'fleetKeyPrefix' | 'shardIds'>,
): string {
  const namespace = hash(
    'sha256',
    JSON.stringify([
      config.identifyKeyPrefix,
      config.fleetKeyPrefix,
      [...config.shardIds].sort((a, b) => a - b),
    ]),
  ).slice(0, 24)
  return `scheduled-tasks-${namespace}`
}

export function ownsTask(
  shardIds: readonly number[],
  required?: number,
): boolean {
  // A standalone client manages all shards itself.
  return (
    required === undefined ||
    shardIds.length === 0 ||
    shardIds.includes(required)
  )
}
