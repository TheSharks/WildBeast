---
title: Configuration
description: Environment variables and how WildBeast validates them.
sidebar:
  order: 2
---

WildBeast reads all of its configuration from environment variables. On
startup the cluster manager loads `apps/discord/.env` (when present) with
Node's built-in env-file support. It then validates the result against a
[zod](https://zod.dev) schema, so invalid configuration produces a startup
error naming the affected variables.

Variables already present in the real environment take precedence over the
`.env` file, so containerized deployments can inject configuration without a
file at all.

## Core

These variables set the token, database, runtime mode, and console output.

| Variable | Required | Description |
| --- | --- | --- |
| `DISCORD_TOKEN` | yes | Bot token. The v8 name `BOT_TOKEN` is accepted as a legacy alias. |
| `DATABASE_URL` | yes | PostgreSQL connection URL. It is validated before the bot logs in. |
| `NODE_ENV` | no | `development` enables debug logging and full trace sampling. |
| `TRACE` | no | Any value raises the log level to trace. |
| `WILDBEAST_TUI` | no | `auto` (default), `on`, or `off`. Controls the [terminal dashboard](/self-hosting/telemetry/#terminal-dashboard) the cluster manager shows in an interactive terminal. Non-interactive environments always get plain logs. |
| `WILDBEAST_HEALTH_PORT` | no | Port for the cluster manager's [health endpoints](/self-hosting/running-in-production/#knowing-its-healthy), `/livez` and `/readyz`. Unset leaves them off. The container image sets `8081`. |

## Commands

Use these variables to choose where commands register, who can run operator
commands, and which link `/invite` returns.

| Variable | Required | Description |
| --- | --- | --- |
| `WILDBEAST_DEV_GUILD_ID` | no | When set, slash commands register in this guild instead of globally. We recommend setting this during development and leaving it unset in production. Boot refuses the combination with `NODE_ENV=production`, because bulk-overwrite registration would remove every global command. |
| `WILDBEAST_INVITE_OVERRIDE` | no | A URL for `/invite` to return instead of the generated OAuth link. |
| `WILDBEAST_OPERATOR_GUILD_IDS` | no | Comma-separated guild ids where operator commands like [`/flags`](/development/features/#flags-operator-command) register. Merged with the `operators.commandGuilds` runtime setting, which changes the list without a restart. Operator commands are never registered globally. |
| `WILDBEAST_OWNER_IDS` | no | Comma-separated user ids allowed to run owner-only commands like [`/flags`](/development/features/#flags-operator-command). Unset means owner-only commands deny everyone. |

## Premium

See [Premium subscriptions](/development/premium/) for how tiers and
limits work.

| Variable | Required | Description |
| --- | --- | --- |
| `WILDBEAST_PREMIUM_SKUS` | no | Comma-separated `skuId:tier` or `skuId:tier:scope` entries mapping the app's monetization SKUs to premium tiers, for example `1315790123456789:premium:guild`. The scope (`user` or `guild`) matches the kind of subscription the SKU is sold as. Unset means premium is off, and everything runs at the free tier. |

## Runtime flags

See [Runtime flags and experiments](/development/features/) for the typed
registry, targeting context, command/task gates, and experiment behavior.

| Variable | Required | Description |
| --- | --- | --- |
| `WILDBEAST_OFREP_URL` | no | Base URL of an OFREP-compatible feature flag service. Unset means gates, experiments, and limits use their in-code defaults. |
| `WILDBEAST_OFREP_TOKEN` | no | Bearer token sent to the OFREP service, for providers that need authentication. |
| `WILDBEAST_OFREP_CACHE_TTL` | no | Seconds a flag evaluation is reused before asking the service again. Defaults to 30. `0` evaluates every time. Remote changes take up to this long to apply. |

## Redis

Redis is required, even for a single cluster, because it backs the
scheduled task queue and identify rate limiting. In multi-cluster setups it
also holds all coordination state (see [Redis](/self-hosting/redis/)).

| Variable | Default | Description |
| --- | --- | --- |
| `REDIS_URL` | — | Full URL (`redis://`, `rediss://`, or `unix://`). When set it overrides `REDIS_HOST`/`REDIS_PORT`/`REDIS_PASSWORD`/`REDIS_DB`. Otherwise those parts apply. |
| `REDIS_HOST` | `localhost` | Redis host. |
| `REDIS_PORT` | `6379` | Redis port (1–65535). |
| `REDIS_PASSWORD` | — | Optional password. |
| `REDIS_DB` | — | Optional logical database index, 0–16383. The index must exist on your Redis server. The default server configuration provides indexes 0–15. |

## Sharding and clustering

See [Clustering](/self-hosting/clustering/) for what these mean in practice.

| Variable | Default | Description |
| --- | --- | --- |
| `WILDBEAST_CLUSTERING_MODE` | `static` | `static` or `autonomous`. |
| `WILDBEAST_CLUSTER_ID` | `<hostname>-<pid>` | Stable identity of this cluster in the fleet. |
| `WILDBEAST_SHARDING_TOTAL` | auto | Total shard count, fleet-wide. In autonomous mode, joins the stored fleet total or bootstraps from Discord's recommendation. Set explicitly to override or migrate the total. |
| `WILDBEAST_SHARDING_START` | `0` | First shard of this cluster's range (static mode only). |
| `WILDBEAST_SHARDING_END` | total − 1 | Last shard of this cluster's range, inclusive (static mode only). |
| `WILDBEAST_DISCORD_API_URL` | Discord | Base URL for Discord REST requests, `http://` or `https://`. Set it to a [rate limit proxy](/self-hosting/clustering/#sharing-rest-rate-limits), for example `http://localhost:8080/api`. |

## Telemetry

See [Telemetry](/self-hosting/telemetry/) for export configuration and
instrumentation details.

| Variable | Description |
| --- | --- |
| `SENTRY_DSN` | Enables Sentry error reporting and tracing. |
| `SENTRY_PROFILE_SESSION_SAMPLE_RATE` | Continuous profiling session rate for shard workers, 0 to 1. Defaults to 0 (profiler off). The cluster manager never profiles. |
| `SENTRY_SPOTLIGHT` | `true` streams events to a local Spotlight sidecar for development. |
| `SENTRY_INCLUDE_PII` | `true` adds usernames, guild names, and channel names to command error reports. By default only ids are attached. |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | Enables OTLP export of traces, metrics, and logs. |
| `OTEL_SERVICE_NAME` | Overrides the reported service name. |
| `OTEL_TRACE_INTERNAL_TARGETS` | Comma-separated hostnames, hostname suffixes, or IP addresses that receive W3C trace headers in addition to the [built-in internal targets](/self-hosting/telemetry/#sentry). |

## Validation behavior

A few rules apply across all variables:

- WildBeast treats empty values (`REDIS_PORT=`) as absent, not as empty
  strings.
- The schema coerces numeric variables and checks their range. `SENTRY_DSN`
  must be a URL, and `WILDBEAST_CLUSTERING_MODE` must be one of its two
  values.
- The cluster manager checks the shard range in a separate step after the
  schema. For example, a `WILDBEAST_SHARDING_END` that doesn't fit inside
  the total stops startup with an `Invalid shard range` error.
