---
title: Redis
description: What WildBeast stores in Redis and how to operate it.
sidebar:
  order: 4
---

WildBeast requires Redis as well as PostgreSQL. A single-cluster deployment
uses Redis for two things: the scheduled task queue and identify rate
limiting. In [autonomous clustering](/self-hosting/clustering/), Redis also
holds all fleet coordination state.

Every cluster in a fleet must point at the same Redis. Use `REDIS_DB` to give
separate fleets separate database indexes on a shared server.

Connect with `REDIS_URL` (a full `redis://`, `rediss://`, or `unix://`
URL) or with the `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` /
`REDIS_DB` parts. When `REDIS_URL` is set, it takes precedence and WildBeast
ignores the parts. See [Configuration](/self-hosting/configuration/#redis)
for the full list.

## What's stored where

| Data | Keys | Lifetime |
| --- | --- | --- |
| Scheduled task queues | BullMQ's own `bull:scheduled-tasks-*` keys | One queue per shard assignment and epoch; retries stay with that assignment |
| Identify rate limiting | `wildbeast:<token-hash>:identify:<bucket>` | Seconds (pacing keys) |
| Login pacing | `wildbeast:<token-hash>:identify:gateway-information` | Seconds (pacing key) |
| Active epoch | `wildbeast:epoch` | Until the next [migration](/self-hosting/resharding/) |
| Pending epoch proposal | `wildbeast:epoch:pending` | 45 seconds without refresh from a parked cluster |
| Fleet membership | `wildbeast:e<N>:clusters` | 15 seconds without a heartbeat |
| Shard leases | `wildbeast:e<N>:shard:<id>:owner` | 45 seconds without renewal |

In autonomous mode, coordination keys include the epoch number
(`wildbeast:e<N>:...`). A cluster heartbeats and holds leases only under the
keys of its own epoch, so membership and leases from an old shard total don't
apply to a new one. The epoch pointer (`wildbeast:epoch`) is global.

Membership is a sorted set scored by Redis server time, so clusters on hosts
with skewed clocks still agree on who's alive.

A lease records the process that owns it: the cluster's ID and a token
unique to that run. No other process, not even one with the same cluster
ID, can acquire that lease until it is released or expires. The
[fencing deadline](/self-hosting/clustering/#safety-model) stops a
cluster that loses Redis access before its leases expire.

## If Redis restarts or is flushed

Losing Redis data forces the fleet to rebuild its coordination state.
Gateway sessions live in the shard workers, so running shards stay
connected. PostgreSQL data, including tags and entitlements, remains intact,
but queued one-off jobs can be lost:

- Membership and leases re-form within seconds, because running clusters
  heartbeat and re-acquire their leases on the next 5-second tick. Heartbeat
  and renewal are independent of slow shard starts and stops.
- A shard that needs to identify while Redis is unreachable waits and
  retries until Redis answers. It never identifies without the identify lock.
- The task queue is recreated when clusters boot, and recurring tasks resume
  their schedules. A one-off job enqueued but not yet run is lost. The
  bot enqueues two of those on every boot, a full entitlement snapshot and
  operator command placement, and their recurring runs also cover both.
- Serving clusters restore the epoch pointer on their next heartbeat. A
  cluster that starts against a Redis with no epoch waits 10 seconds before
  it creates one, so a fleet that is still serving restores its own first.
  Don't flush Redis in the middle of a
  [shard total migration](/self-hosting/resharding/), because the flush
  deletes the pending proposal.

We recommend enabling Redis persistence in production, such as an append-only
file with `appendfsync everysec`. This helps preserve queued jobs and
coordination state across Redis restarts. Recovery still depends on which
writes reached disk.

## Sizing

Redis stores one lease key per shard, a few fleet-wide coordination keys, and
the task queues. Monitor memory use as queue sizes grow. Keep Redis close to
the clusters to reduce latency for lease renewals and identify requests.
