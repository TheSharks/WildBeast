---
title: Clustering
description: Sharding terminology and how to distribute WildBeast across clusters.
sidebar:
  order: 6
---

WildBeast runs each shard in a worker thread and groups those workers into
clusters. You can keep everything in one process or spread the workload
across machines as your bot grows.

## Sharding terminology

A shard worker is a thread, a cluster is a process, and the fleet is the
whole deployment.

| Term | Meaning in WildBeast |
| --- | --- |
| Shard worker | The Node.js worker thread that connects a shard to Discord and handles its commands, events, and scheduled tasks. |
| Cluster | One WildBeast Node.js process containing a cluster manager and the shard workers assigned to it. You can run clusters on the same machine or on separate machines or containers. |
| Cluster manager | The main thread of a cluster process. It starts and stops that cluster's shard workers and, in autonomous mode, coordinates their ownership through Redis. |
| Fleet | All the clusters running the same bot together. A deployment with one cluster is a fleet of one. |
| Shard total | The number of shards across the whole fleet. This is `WILDBEAST_SHARDING_TOTAL`, not the number of clusters or the number of shards assigned to one cluster. |

For example, a fleet with eight shards and two clusters might assign shards
`0` through `3` to `cluster-1` and shards `4` through `7` to `cluster-2`.
Each cluster runs four shard workers.

Adding a third cluster gives the fleet another process to run those same
eight shards. Increasing the shard total changes how guilds map to shards
and requires a [shard total migration](/self-hosting/resharding/).

## Modes

The clustering mode decides who assigns shards. In static mode, you give each
cluster a fixed range. In autonomous mode, the clusters calculate the
assignment from shared Redis state.

:::caution
Every cluster of one fleet must use the same mode. A static cluster doesn't
take leases, so beside an autonomous fleet it runs the same shards a second
time, and WildBeast doesn't detect that. To switch a fleet between modes,
stop every cluster first. Separate fleets need separate `REDIS_DB` indexes.
:::

### Static (default)

Each cluster serves a fixed shard range:

```bash
# Cluster 1
WILDBEAST_SHARDING_START=0 WILDBEAST_SHARDING_END=3 WILDBEAST_SHARDING_TOTAL=8

# Cluster 2
WILDBEAST_SHARDING_START=4 WILDBEAST_SHARDING_END=7 WILDBEAST_SHARDING_TOTAL=8
```

With no sharding variables set, a single cluster runs every shard Discord
recommends. Scaling means editing ranges and redeploying.

### Autonomous

Clusters discover each other through Redis and redistribute shards as
clusters join, leave, or crash. Run the same code and fleet configuration on
each cluster, with a different `WILDBEAST_CLUSTER_ID` for each one. Every
cluster manager participates, and there is no central leader.

```bash
WILDBEAST_CLUSTERING_MODE=autonomous
WILDBEAST_CLUSTER_ID=cluster-1   # stable per replica
```

Every 5 seconds, each cluster updates its membership record in Redis, called a
heartbeat. It uses [rendezvous hashing](https://en.wikipedia.org/wiki/Rendezvous_hashing)
to calculate its shard assignment from the live member list. Every cluster
calculates the same assignment. Each cluster's reconciler then starts or stops
local workers to match that assignment.

You can leave `WILDBEAST_SHARDING_TOTAL` unset. A new fleet uses Discord's
recommended shard count and stores it in Redis. Simultaneous starters adopt
whichever total is stored first. Later clusters use the stored total without
fetching another recommendation, so changes to Discord's recommendation don't
trigger a migration. An automatically sized cluster joins the active epoch
even while a [migration](/self-hosting/resharding/) is pending.

Set `WILDBEAST_SHARDING_TOTAL` explicitly to choose a total or start a
[shard total migration](/self-hosting/resharding/). Adding or removing clusters
doesn't change the total or create a new epoch.

Heartbeat and lease renewal run on their own loop, separate from starting and
stopping shards. A worker can spend its full drain grace stopping, or wait in
the global identify queue while starting, and the cluster still renews its
membership and the leases it already holds.

When a cluster joins, the current owners hand over the shards that hash to it
after a 10-second settle window. When one leaves gracefully (SIGTERM), it
releases its leases and withdraws, and survivors pick its shards up after the
same settle window. When one crashes, its membership entry (15s TTL) and leases (45s TTL)
expire and survivors take over within about a minute.

:::tip[Use a stable cluster ID]
Use a stable `WILDBEAST_CLUSTER_ID` (a StatefulSet ordinal, a machine name).
A restarted cluster with the same ID hashes to exactly the shards it had
before, so a rolling deploy moves only the shards of the cluster being
restarted.
:::

Each running cluster needs its own ID. A lease belongs to the process that
acquired it, so two processes that share an ID never run the same shard. They
do count as one member, and shards aren't balanced between them. Because a lease
belongs to one process, a cluster restarted after a crash waits for its
previous leases to expire (up to 45 seconds) before it serves those shards
again. A cluster that shut down cleanly released its leases and gets them back
at once. If a restarted cluster still doesn't start its shards after 45
seconds, check for another process running with the same
`WILDBEAST_CLUSTER_ID`.

## What a handoff costs

A shard that moves to another cluster starts a new gateway session there.
Discord sends the bot's user, application, and guilds only in response to an
identify, so a worker can't take over a session another process opened. The
old owner closes its session and releases the lease, then the new owner
identifies.

Identifies go through a global queue. Discord allows one gateway identify
per 5 seconds per rate-limit bucket, per bot token, across *all* processes.
A Redis lock coordinates identifies within each rate-limit bucket so
clusters sharing Redis follow the same pacing. Each handoff also uses one
start from the bot's daily session start limit.

A shard worker that loses its connection still resumes its own session, as
any Discord bot does. That happens inside the worker and doesn't involve
Redis.

## Sharing REST rate limits

Each shard worker has its own REST client and sees only the rate limit
headers of its own requests. Two workers that call the same route can
exceed its limit between them, and Discord answers the extra request with
a 429. discord.js waits and retries, so the request still succeeds. Discord
temporarily blocks an IP address that receives 10,000 responses with status
401, 403, or 429 in 10 minutes.

Most of WildBeast's requests are command responses. Discord doesn't count
those toward the global limit of 50 requests per second, and one worker
answers each command. The routes that workers share are guild tag commands
and entitlement fetches.

Two startup routes have tighter limits, and the fleet stays under them
without a proxy:

- Only shard 0's worker registers the application commands. Discord allows
  two overwrites of the command list every 30 seconds. New and changed
  commands appear once shard 0 is ready.
- Every worker asks Discord for gateway information when it logs in, and
  Discord allows two of those requests every five seconds. Workers take
  turns through a Redis lock, one login every 2.75 seconds across the fleet.

To track the limits in one place, run
[discord.js's proxy](https://github.com/discordjs/discord.js/tree/main/apps/proxy-container)
and point every cluster at it:

```sh
docker run -d --restart unless-stopped --name discord-proxy \
  -p 127.0.0.1:8080:8080 discordjs/proxy
```

```sh
WILDBEAST_DISCORD_API_URL=http://localhost:8080/api
```

The proxy doesn't forward a request on an exhausted bucket. It answers with
a 429 of its own, and the worker waits and retries.

- Run one proxy per bot token. It keeps the limits in memory, so a second
  proxy would see only part of the requests.
- Every REST request goes through the proxy, command responses included.
  While it is unreachable the bot can't answer commands.
- Workers don't count the proxy's 429s in `discord_rest_rate_limited_total`.
- The cluster manager still asks Discord directly for the recommended shard
  total.

A bot with one shard has one REST client and gains nothing from the proxy.

## Safety model

Two clusters can calculate different assignments while their views of the
member list differ, so the assignment alone never decides which cluster runs a
shard.

A cluster serves a shard only while it holds that shard's Redis lease, and a
new owner can't acquire the lease until the previous owner releases it or it
expires. The fencing deadline stops a cluster that loses Redis access before its
leases expire.

Membership must be stable for 10 seconds before shards move. Each membership
change restarts this settle window, so a flapping cluster or a rolling deploy
doesn't move shards on every change.

A cluster that cannot reach Redis for 15 seconds fences itself and stops serving
its shards, before its leases can expire and another cluster picks them up. The
deadline runs on its own timer, so it also holds when a Redis call hangs
instead of failing. A single failed coordination round trip doesn't fence the
cluster. It retries a failed round after a second, so a brief Redis
interruption can recover before the deadline.

A cluster that loses one lease terminates that shard's local worker at once,
without the drain grace, because the new lease holder can already be starting
the shard. The reconciler tries to acquire the lease again only after that
worker is dead. A cluster drains several shards concurrently, but it holds each
lease until that shard's worker is dead.

Guild-to-shard routing is `(guild_id >> 22) % total`, so every serving cluster
uses the total stored for the active epoch. A cluster with a different explicit
override parks. [Changing the shard total](/self-hosting/resharding/) explains
how a migration moves the fleet to a new total.

## Operating notes

- All clusters must share the same Redis (`REDIS_*` variables).
- WildBeast exports shard readiness, ownership, handoffs, and fleet membership
  as metrics. See the [metrics reference](/self-hosting/metrics/). Alert on
  the `discord_manager_shard_up` gauge.
- Identify pacing means a cold fleet start takes roughly 5.5 seconds per
  shard per rate-limit bucket. Handoffs wait in the same queue.
