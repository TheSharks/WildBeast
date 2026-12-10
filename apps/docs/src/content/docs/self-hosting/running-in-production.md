---
title: Running in production
description: The process model, lifecycle, and how to supervise WildBeast.
sidebar:
  order: 5
---

A production cluster is one Node.js process:

```bash
pnpm build
NODE_ENV=production node apps/discord/dist/cluster.mjs
```

`pnpm --filter @thesharks/discord start` runs the same entry point.
Configuration comes from the environment or `apps/discord/.env`. See
[Configuration](/self-hosting/configuration/).

## Database migrations

The bot never migrates on boot. Apply the schema before starting or
restarting the fleet. Export `DATABASE_URL` in the shell that runs the
migration command, because the command does not load `apps/discord/.env`.

```bash
pnpm --filter @thesharks/drizzle migrate
```

Apply migrations once before rolling out the clusters. You can rerun the
command, because it skips migrations already applied. A worker checks for the current schema before it
opens Redis or logs in. Against an unmigrated database it logs
`Database schema is out of date: run migrations` and exits, so a missed
migration fails the rollout instead of the first command.

## Container images

Prebuilt multi-architecture images (amd64 and arm64) are published to GitHub
Container Registry:

```bash
docker pull ghcr.io/thesharks/wildbeast:latest
docker run --env-file apps/discord/.env ghcr.io/thesharks/wildbeast:latest
```

`latest` tracks the newest stable release. Pin a version tag (`9`, `9.0`,
or `9.0.0`) for controlled upgrades, or use `edge` for the latest master
build.

To build the image yourself instead, use the monorepo root as the build
context so pnpm can resolve and compile the local workspace packages:

```bash
docker build -f apps/discord/Dockerfile -t wildbeast .
docker run --env-file apps/discord/.env wildbeast
```

### Verifying an image

Images from version 9 on are signed by the workflow that builds them, so you
can check where an image came from before you run it. Both checks below fail
for an image that a GitHub Actions workflow in the WildBeast repository
didn't build.

With the [GitHub CLI](https://cli.github.com/), verify the build provenance:

```bash
gh attestation verify oci://ghcr.io/thesharks/wildbeast:9 --repo TheSharks/WildBeast
```

With [cosign](https://docs.sigstore.dev/cosign/system_config/installation/)
3 or later, verify the signature:

```bash
cosign verify ghcr.io/thesharks/wildbeast:9 \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-identity-regexp '^https://github\.com/TheSharks/WildBeast/\.github/workflows/docker-publish\.yml@refs/tags/'
```

That pattern accepts release tags only. An `edge` image is built from
`master`, so end the pattern with `@refs/heads/master$` to verify one. An
admission controller such as Kyverno or the Sigstore policy controller can
enforce the same identity for every pod.

Each image also carries a software bill of materials (SBOM), which lists the
packages inside it:

```bash
docker buildx imagetools inspect ghcr.io/thesharks/wildbeast:9 --format '{{ json .SBOM }}'
```

A tag can move to a newer image, and a digest can't. To run exactly the image
you verified, deploy it by the digest that `gh attestation verify` or
`cosign verify` prints, as `ghcr.io/thesharks/wildbeast@sha256:...`.

### Docker Compose

`apps/discord/docker-compose.yml` runs the bot together with the PostgreSQL
and Redis it needs. Put `DISCORD_TOKEN` in `apps/discord/.env`,
then from the repository root:

```bash
docker compose -f apps/discord/docker-compose.yml up -d
```

The file builds the image from your checkout, applies the database
migrations in a one-shot `migrate` service, and starts the bot only after
that service succeeds. The `migrate` service runs again on every `up`, so
pulling a new version and running `up -d --build` also migrates.

Compose sets `DATABASE_URL` and `REDIS_URL` itself, pointing at the bundled
services, and those values win over the ones in `.env`. Everything else in
`.env` applies as usual. The image runs with `NODE_ENV=production`, and boot
refuses that combined with `WILDBEAST_DEV_GUILD_ID`, so remove the variable
from `.env` first.

The file runs the bot in [autonomous clustering mode](/self-hosting/clustering/#autonomous),
even with one replica. The replicas find each other through Redis, and you
don't need to set `WILDBEAST_CLUSTER_ID`. To spread the shards over more
processes, raise the replica count:

```bash
docker compose -f apps/discord/docker-compose.yml up -d --scale bot=3
```

Compose leaves the running replicas alone and starts the new ones. After the
10-second settle window, the current owners hand over the shards that now
belong to a new replica, and the new owner identifies them through the shared
identify queue. During a rebuild, Compose replaces every replica at once, so
all shards are offline until they have identified again.
`WILDBEAST_SHARDING_START` and `WILDBEAST_SHARDING_END` are static-mode
settings and fail boot here, so remove them from `.env`.

Inside the container, `localhost` is the container itself. To send telemetry
to a collector on the host, such as the bundled
[dashboards stack](/self-hosting/dashboards/), set
`OTEL_EXPORTER_OTLP_ENDPOINT=http://host.docker.internal:4318`.

The database password in the file is a default. The database is reachable
only inside the Compose network, because the file publishes no ports. Change
the password before you publish the database port.

`NODE_ENV=production` sets the log level to info and lowers trace sampling
to production rates (see [Telemetry](/self-hosting/telemetry/)). Any other
value except `development` does the same. An unset `NODE_ENV` counts as
`development`.

## Process model

The entry point is the cluster manager. It validates the environment, resolves
the cluster identity, and runs every shard as a worker thread inside the
same process. A cluster has one pid and no child processes. This affects
resource limits and telemetry:

- Memory and CPU limits apply to the cluster as a whole, not per shard.
  Size containers for the sum of the shards they run.
- In telemetry, the manager reports as `@thesharks/discord-manager` and
  each shard worker as `@thesharks/discord` with its shard id as
  `service.instance.id`.

Even a single cluster requires a reachable Redis, because Redis backs the
scheduled task queue and the identify rate limiter.

If you're upgrading an existing v8 deployment,
[Upgrading from v8](/self-hosting/upgrading-from-v8/) covers the dropped
settings and other differences.

## Startup

:::caution[Upgrading from the shared task queue]
Stop all old workers before starting a version that uses shard-owned task
queues, and apply the database migrations first. Migration
`0012_operator-command-ownership` identifies
[operator command placements](/development/database/#operator-command-ownership).

New workers don't consume the old `scheduled-tasks` Redis queue. Pending
one-off jobs aren't transferred, but boot reconciliation and new schedules
cover maintenance work. Keep the old queue until you've verified the upgrade.
WildBeast also leaves queues from previous shard totals or epochs untouched.
:::

A worker opens its resources in a fixed order. It validates the environment
first, then opens the database and checks the schema, connects to Redis,
initializes the feature flag provider, logs in to Discord, and finally starts
taking scheduled jobs. If a step fails, the worker closes every resource it
opened so far in reverse order and exits with code 1 and a
`WildBeast startup failed:` line naming the cause. The optional feature flag
provider is the exception. The worker logs a failed provider and continues
without it. The worker doesn't accept commands until every resource is open.

## Shutdown

`SIGTERM` and `SIGINT` both shut down gracefully. The manager relays the
signal to the shard workers as a message (signals don't reach worker
threads), and each worker runs the same ordered stop:

1. Stop accepting work. A command that arrives now gets an immediate
   "temporarily unavailable" reply instead of timing out, and a queued job
   waits for a retry on the same shard assignment's queue.
2. Drain the commands, events, and jobs already admitted, for up to 10
   seconds.
3. Close the task queue worker, then the gateway connection, then the flag
   provider, Redis, the database, and telemetry.

The manager waits up to 20 seconds, then terminates any worker that is still
running. Shards drain concurrently in both clustering modes, so that is one
window per cluster rather than 20 seconds per shard. Worker OpenTelemetry
flushes are bounded at 5 seconds, followed by Sentry's 2-second flush, which
leaves the rest of the manager grace for gateway cleanup. If draining exceeds
its deadline, the worker leaves storage untouched and exits with code 1 rather
than closing a database under running work.

In autonomous mode the cluster keeps heartbeating and renewing its shard
leases while the workers stop, and the 15-second fencing deadline still
applies. It releases each lease once that shard's worker is dead, then
withdraws from fleet membership, so the surviving clusters pick up its shards
after the 10-second settle window instead of waiting for leases to expire.
Give the process at least 30 seconds before a hard kill (Kubernetes'
default `terminationGracePeriodSeconds` is fine).

## Supervision

Run the process under a supervisor (systemd, Kubernetes, Docker restart
policies) that restarts on non-zero exit. The manager exits with code `1` when
startup fails on an invalid environment, an unreachable Discord, or a
conflicting live [epoch proposal](/self-hosting/resharding/).

A cluster that was cut off while the fleet migrated to a new epoch doesn't
exit. It stays fenced with no shards until you
[fix its total and restart it](/self-hosting/troubleshooting/#the-cluster-starts-but-serves-nothing).

You don't need to supervise individual shards. The manager respawns a crashed
shard worker in static mode, and the
[reconciler](/self-hosting/clustering/) does in autonomous mode.
`discord_manager_shard_launches_total` counts each respawn.

## Knowing it's healthy

Set [`WILDBEAST_HEALTH_PORT`](/self-hosting/configuration/#core) and the
cluster manager answers two HTTP endpoints on that port. The container image
sets it to `8081`.

| Endpoint | Returns 200 when |
| --- | --- |
| `/livez` | The cluster manager process can respond. |
| `/readyz` | Every shard this cluster should run is ready. Otherwise it returns 503. |

`/readyz` also returns the detail as JSON, for example
`{"ready":false,"phase":"serving","shards":{"expected":2,"ready":1}}`. Which
shards the cluster should run depends on the
[clustering mode](/self-hosting/clustering/#modes):

- In static mode, it's every shard in the cluster's list.
- In autonomous mode, it's the shards assigned to the cluster. A cluster
  that's assigned no shards is ready. A cluster isn't ready before its first
  assignment, about 10 seconds after it joins the fleet, or while it's
  fenced.
- A cluster that's parked during a
  [shard total change](/self-hosting/resharding/) is ready, so a rolling
  deploy can continue and drain the old fleet.

A shard isn't ready while it reconnects to the Gateway, so `/readyz` can
return 503 for a second or two during normal operation. Wait for three failed
checks before you act on it.

The image's `HEALTHCHECK` calls `/livez` only. Docker Swarm and tools such as
autoheal restart an unhealthy container, and a restart while Discord is
unreachable fixes nothing. It makes every shard identify again, and each
identify uses one start from the bot's
[daily session start limit](/self-hosting/clustering/#what-a-handoff-costs).
If you run a shard worker directly with `start:worker`, disable the health
check, because only the cluster manager serves the endpoints.

On Kubernetes, use both endpoints:

```yaml
livenessProbe:
  httpGet:
    path: /livez
    port: 8081
readinessProbe:
  httpGet:
    path: /readyz
    port: 8081
  failureThreshold: 3
```

The endpoints listen on every interface and have no authentication. They
report only the phase and shard counts, but don't publish the port outside
the host or cluster.

For alerting, use the `discord_manager_shard_up` gauge. It's one gauge per
shard and reads `1` once the shard is ready. Alert when any shard reads 0, and
in autonomous mode alert on `discord_cluster_fenced == 1`. The
[metrics reference](/self-hosting/metrics/) lists everything else, and the
bundled [dashboards and alert rules](/self-hosting/dashboards/) include alerts
on both metrics.
