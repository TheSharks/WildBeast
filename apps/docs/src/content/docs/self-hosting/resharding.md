---
title: Changing the shard total
description: Migrating the fleet to a new shard count with a rolling deploy.
sidebar:
  order: 7
---

Use this guide to change the number of shards in an autonomous fleet. If
you're new to the process model, start with
[Sharding terminology](/self-hosting/clustering/#sharding-terminology).

The shard total decides which guilds land on which shard (`(guild_id >> 22) %
total`), so clusters running different totals must never serve at the same time.
WildBeast handles this with epochs. Each epoch is a generation of the fleet with
a fixed shard total and its own membership and leases.

When `WILDBEAST_SHARDING_TOTAL` is unset, Discord's recommendation initializes
the total only for a new fleet. Existing fleets keep their stored total even
if the recommendation changes. If you remove an explicit override, the cluster
adopts the stored fleet state. It doesn't reset the total to Discord's
recommendation.

## How a migration runs

In autonomous mode, change the total by rolling out a new
`WILDBEAST_SHARDING_TOTAL`:

1. Clusters restarted with the new total see that it differs from the active
   epoch and park as members of the next epoch. They log a warning and
   serve nothing yet (`discord_cluster_epoch_parked` reads 1).
2. Old-total clusters keep serving, absorbing shards from drained peers via
   normal rebalancing. Those remaining clusters must have enough capacity
   to serve the old shard total until they stop.
3. Once the last old-total cluster is gone, one parked cluster atomically
   promotes the new epoch, and the parked fleet starts serving. Every shard
   identifies fresh. A cluster that shuts down cleanly is gone at once. One
   that crashed or lost Redis counts as gone 45 seconds after its last
   heartbeat. That is the lease TTL, which also bounds how long it can keep
   serving.

After the old fleet drains, allow time for every new shard to identify and
become ready. A finished deploy doesn't mean all shards are already serving.

You must also restart or stop automatically sized clusters that are serving
the old epoch, so that it drains. Those starting while a migration is pending
join the pending epoch, without fetching a recommendation or proposing another
total. Roll out the explicit override first to establish that proposal.

## Failure handling

- A cluster restarted with a stale total after a migration remains parked,
  because the active epoch never drains while correctly configured
  clusters serve. Fix its configuration and redeploy it.
- Proposing two different new totals at once is a configuration error. While
  the first pending fleet is alive, a cluster with the second total refuses
  to start and logs a message naming both totals. Parked clusters refresh
  their proposal. If they all disappear, it expires after 45 seconds, and a
  corrected rollout can propose a replacement without manually editing Redis
  keys.
- A parked fleet that outlives its own proposal (a Redis outage longer than
  45 seconds) re-claims it on the next poll and the migration continues. If
  a different total claimed the slot in the meantime, or was promoted under
  the epoch the cluster was waiting on, the cluster exits with an error
  naming both totals so the supervisor can restart it against the corrected
  configuration.
- A promotion can leave a serving cluster behind only if that cluster was
  cut off from Redis for longer than the 45-second lease TTL, by which time
  fencing has stopped its shards. That cluster can't heartbeat into the old
  epoch again. It detects that the epoch moved, logs a fatal message, and
  exits so the supervisor can restart it.

## Choosing a total

Discord recommends roughly 1,000–2,500 guilds per shard, and it assigns large
bots a required multiple. Changing the total requires every shard to identify
again. Choose a total with capacity for expected growth. You can add machines
to an autonomous fleet without changing its shard total. Increase the total
when individual shards need to serve fewer guilds.
