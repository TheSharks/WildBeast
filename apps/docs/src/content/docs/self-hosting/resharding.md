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

Automatically sized clusters join the active epoch even while a migration is
pending, so they keep the old epoch from draining. Every cluster that should
move to the new total must get the explicit `WILDBEAST_SHARDING_TOTAL`. After
the migration you can remove the override again, because a cluster without
one adopts the stored fleet state. An automatically sized cluster follows a
pending proposal only when no active epoch exists.

## Failure handling

- A cluster restarted with a stale total after a migration remains parked,
  because the active epoch never drains while correctly configured
  clusters serve. Fix its configuration and redeploy it. Automatically sized
  clusters that restart meanwhile join the active epoch, not the stale
  proposal.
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
- If the active epoch key (`wildbeast:epoch`) is lost during a migration,
  parked clusters keep their proposal alive and log a warning that the key
  is missing. They never promote over a missing key. A serving cluster of the
  old epoch restores the key on its next 5-second heartbeat, and the
  migration continues. If no cluster of the old epoch is left, stop every
  parked cluster for 45 seconds so the proposal expires, then start them
  again. They create a new first epoch with their configured total.
- An automatically sized cluster that parked while the active key was missing
  exits with an error once the key is back, and rejoins the active epoch when
  the supervisor restarts it.
- If the active key was recreated with an epoch below the pending one, the
  proposal can never be promoted. Parked clusters exit with an error and stop
  refreshing it, so it expires within 45 seconds. A cluster restarted after
  that proposes the epoch after the active one. A cluster restarted sooner
  exits again.
- A promotion can leave a serving cluster behind only if that cluster was
  cut off from Redis for longer than the 45-second lease TTL, by which time
  fencing has stopped its shards. That cluster can't heartbeat into the old
  epoch again, so it stays fenced with no shards and logs `Epoch N is no
  longer the fleet's active epoch` on every heartbeat. Fix its total and
  restart it.

## Choosing a total

Discord recommends roughly 1,000–2,500 guilds per shard, and it assigns large
bots a required multiple. Changing the total requires every shard to identify
again. Choose a total with capacity for expected growth. You can add machines
to an autonomous fleet without changing its shard total. Increase the total
when individual shards need to serve fewer guilds.
