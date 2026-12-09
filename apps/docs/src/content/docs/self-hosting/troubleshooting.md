---
title: Troubleshooting
description: Symptoms, causes, and fixes for common WildBeast problems.
sidebar:
  order: 11
---

When diagnosing a failure, raise the log level first. `NODE_ENV=development`
enables debug logging, and setting `TRACE` to any value raises it to trace.

## The process exits immediately

An immediate exit means startup failed before the cluster began serving. The
last log line names the stage that failed, and each stage has its own
message.

### `Invalid environment:` followed by field errors

The [configuration](/self-hosting/configuration/) failed validation before
anything started. The message names the exact variables. Typical causes are
a missing `DISCORD_TOKEN` or an out-of-range number.

### `Failed to start cluster:` with exit code 1

The cluster manager itself failed to start. The attached error is usually a
conflicting shard total proposal during a
[migration](/self-hosting/resharding/). Two different new totals were
proposed at once, and the message names both.

### `WildBeast startup failed:` in a shard worker

The worker opened its resources in order and one of them failed. The worker
closes everything it opened before the failure. The line names the cause:

- `Database schema is out of date: run migrations` or `Entitlement mirror
  state missing: run migrations`. Apply the
  [migrations](/self-hosting/running-in-production/#database-migrations)
  and restart.
- Connection errors from `pg` or ioredis. Check `DATABASE_URL`, the
  `REDIS_*` variables, and that both services accept connections from the
  host.
- `TokenInvalid`. Discord rejected the token in `DISCORD_TOKEN`.

### `Fleet moved to epoch N (...); this cluster's configuration is stale`

The fleet completed a shard total migration while this cluster was fenced
off or down. If it has an explicit `WILDBEAST_SHARDING_TOTAL`, update it to
the new total or remove the override and redeploy. Automatically sized clusters
adopt the stored epoch on restart.

## The cluster starts but serves nothing

When the process stays up but no shards come online, the cluster is either
waiting on the rest of the fleet or has stopped its own shards. The log
tells you which.

### `Joining epoch N (... shards); parked until the old fleet drains`

This isn't an error. The cluster has joined a pending shard total migration and
is waiting for the [rolling migration](/self-hosting/resharding/) to complete.
It starts serving once the last old-total cluster has shut down, or 45 seconds
after the last heartbeat of one that crashed. If it stays
parked forever, some cluster is still running the old total. Find it via the
`discord_cluster_epoch` metric.

### `Cluster fleet disagrees on total shards.`

A cluster joined an existing epoch with a different
`WILDBEAST_SHARDING_TOTAL` than the fleet agreed on, without going through
a migration. Fix the total to match the fleet, or perform a
[shard total change](/self-hosting/resharding/).

### `Coordination unreachable beyond the fencing deadline; stopping all shards.`

The cluster couldn't reach Redis for longer than the fencing deadline and
stopped its shards before its leases expire and another cluster takes them
over. The deadline is 15 seconds without a successful coordination round.
That leaves the 20-second worker-stop grace period inside the 45-second lease TTL.
`discord_cluster_fenced` reads 1 while the cluster is fenced.

Recovery is automatic. Once Redis is reachable again the cluster logs
`Coordination recovered; resuming shard ownership` and re-acquires its
share. Check Redis availability and network connectivity.

## Shards are slow or crash

Check shard logs when workers crash, startup takes longer than expected, or
shutdown repeatedly exceeds its deadline.

### Shards take a long time to become ready

This is expected on cold starts. Identifies are rate-limited globally through
Redis at roughly 5.5 seconds per shard per rate-limit bucket. The manager sets
no spawn timeout, because a shard can wait in that queue. A 100-shard fleet
identifying from scratch takes minutes. A shard handed to another cluster
identifies through the same queue. See
[What a handoff costs](/self-hosting/clustering/#what-a-handoff-costs).

### `Shard N died unexpectedly.`

The worker thread crashed. The manager respawns it in static mode, and the
reconciler does in autonomous mode. The manager reports the crash to Sentry
when Sentry is configured. Look at the shard's logs right before the death.
Repeated deaths of the same shard usually point at a guild-specific payload
or memory pressure.

### `Shard N did not exit in time; terminating it` during shutdown

The worker didn't finish its graceful exit within the grace period, so the
manager terminated it. Some work or telemetry may not have finished.
If this happens repeatedly, inspect the preceding logs for blocked cleanup.

## Slash commands don't appear

Missing commands are almost always a registration or scoping issue rather
than a runtime failure. Check these causes in order:

1. The bot needs the `applications.commands` OAuth scope. Reinvite it with
   the scope included. You don't need to kick it first.
2. During development, commands register to a specific development guild
   (via `WILDBEAST_DEV_GUILD_ID`) rather than globally, so a self-hosted
   instance won't see them in other servers until you adjust or unset that
   variable.
3. Registration can take time to appear in Discord. Check the registration
   logs for errors before retrying.
4. `/flags` only exists in the guilds listed in `WILDBEAST_OPERATOR_GUILD_IDS`
   or the `operators.commandGuilds` runtime setting, and only server admins
   see it there. If it appears but answers `This command is reserved for the
   bot owner`, add your user id to `WILDBEAST_OWNER_IDS`.

## Background jobs don't run

Some jobs run only on the worker that owns shard 0, so a job that appears
stuck is usually waiting for the right worker or for fresh data. Both cases
log why.

### `<name> requires shard 0, which this worker does not own`

The entitlement snapshot, promoted command repair, and operator command
placement run only on the worker that owns shard 0. This error means a job
ran before that shard was ready, or after the worker lost it. Check shard 0's
gateway connection and the worker's shard assignment. Retries stay on that
worker's queue and don't transfer work to another shard.

### `Deferring over-cap demotion` in the promoted command repair

The entitlement mirror has no completed snapshot fresh enough to prove a
guild lost its subscription, so the repair kept its commands. It resolves
itself after the next successful snapshot, which
`discord_entitlement_reconcile_total` counts. If snapshots keep failing,
the log line before it names the API error.

## Where to look

When the logs alone don't explain a problem, these signals narrow it down.

| Signal | Where |
| --- | --- |
| Readiness per shard | `discord_manager_shard_up` gauge |
| Crash loops | `discord_manager_shard_launches_total` vs `_deaths_total` |
| Fleet state | `discord_cluster_epoch`, `discord_cluster_epoch_parked`, `discord_cluster_fenced` |
| Errors with stack traces | Sentry (when `SENTRY_DSN` is set) |
| Everything else | The [metrics reference](/self-hosting/metrics/) and [dashboards](/self-hosting/dashboards/) |

If you're stuck, ask in the [Discord server](https://discord.gg/wildbot)
with the log lines around the failure.
