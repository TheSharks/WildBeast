import { hash } from 'node:crypto'

// Rendezvous hashing: deterministic owner per shard, minimal movement on membership change.
function weight(clusterId: string, shardId: number): bigint {
  return hash('sha256', `${clusterId}\0${shardId}`, 'buffer').readBigUInt64BE(0)
}

export function shardOwner(
  shardId: number,
  members: readonly string[],
): string {
  if (members.length === 0) {
    throw new Error('Cannot assign shards without cluster members')
  }

  let best = ''
  let bestWeight = -1n
  // Sort for deterministic tie-breaks.
  for (const member of [...members].sort()) {
    const memberWeight = weight(member, shardId)
    if (memberWeight > bestWeight) {
      bestWeight = memberWeight
      best = member
    }
  }
  return best
}

export function assignShards(
  members: readonly string[],
  totalShards: number,
): Map<number, string> {
  const assignment = new Map<number, string>()
  for (let shardId = 0; shardId < totalShards; shardId++) {
    assignment.set(shardId, shardOwner(shardId, members))
  }
  return assignment
}

export function shardsFor(
  clusterId: string,
  members: readonly string[],
  totalShards: number,
): number[] {
  const shards: number[] = []
  for (let shardId = 0; shardId < totalShards; shardId++) {
    if (shardOwner(shardId, members) === clusterId) {
      shards.push(shardId)
    }
  }
  return shards
}
