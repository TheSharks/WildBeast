---
title: Testing
description: Running and writing tests for the WildBeast framework.
sidebar:
  order: 8
---

WildBeast's tests cover the logic the project owns, using fake dependencies
or real PostgreSQL, Redis, and telemetry services. For service unit tests,
pass fake dependencies to the constructor.

## Running tests

There are two entry points, depending on whether you have Docker available:

```bash
# Unit tests only, no external services needed
pnpm test

# Everything, including the PostgreSQL, Redis, and OpenTelemetry suites.
# Provisions disposable Docker containers and tears them down afterwards.
pnpm test:integration
```

Integration suites run when their environment variables are set:
`DATABASE_URL`, `REDIS_URL`, and `OTEL_E2E_OUTPUT`. Leave these unset to run
only unit tests. Setting them requires the corresponding services to be
available. The PostgreSQL suites replace whole tables, so `DATABASE_URL`
must point at a disposable database with every migration applied. CI runs
the full integration suite.

## What's covered

The suite covers these behaviors:

- Runtime lifecycle: startup order, unwinding after a failed resource,
  draining before teardown, joined stop requests, and drain deadlines, all
  against fake resources (`runtime.test.ts`, `composition.test.ts`).
- Fleet management: static spawning, parked clusters, handoff stops, and
  grace-period termination (`fleet.test.ts`),
  plus the identify throttler, rendezvous assignment, leases, the
  reconciler, and epoch migrations against a real Redis.
- Tags and premium: concurrent caps, authorization, guild isolation, durable
  promotion intents across lost REST responses and failed commits, deferred
  revocation, snapshot races, and freshness rules, against a real PostgreSQL
  database (`tags.integration.test.ts`, `premium.integration.test.ts`).
- Commands and gates: what the command base class does around a command,
  which is autocomplete gating, draining behavior, and experiment
  completion (`tagCommand.test.ts`), plus the shared gate evaluation and
  the preconditions (`gates.test.ts`).
- Scheduled tasks and operator commands: admission, gating, shard ownership
  deferral, and per-guild placement (`tasks.test.ts`,
  `operatorCommands.test.ts`).
- Piece loading: the compiled pieces are loaded through real Sapphire stores
  against a stubbed container. The test asserts that every exported piece
  registers exactly once, resolves its emitter, has its gate, and carries
  its base-class wrapper (`structure.test.ts`).
- Telemetry: the analytics pipeline is verified end to end against a real
  OpenTelemetry collector over both OTLP/HTTP and OTLP/gRPC. Unit tests
  cover the logger bridge, the metrics listeners, and the metric helpers
  with in-memory exporters, and `tui.test.ts` covers the metric feed from
  shard workers to the terminal dashboard. When changing a metric, update
  any dashboards, alerts, and documentation that use it.
- Environment validation: the zod schema, including the legacy `BOT_TOKEN`
  alias and coercion rules, and the locale files against every key the
  source resolves.

## What gets a test

Test logic the project owns that makes a decision: a parser, a gate, a
service, a lifecycle. Before writing a test, name the regression it catches.
If the answer is that someone changed the wording or the layout, skip it.

Don't test:

- A command's reply: its content, components, or layout.
- Strings and translations.
- What discord.js, Sapphire, i18next, or an outside API already does.
- A constant, a catalog item by item, or a generated file.

A command with logic keeps it in a function or a service, and the test goes
there. The [cookbook](/development/command-cookbook/#decide-what-to-test)
has an example.

## Writing tests

The `@thesharks/test-utils` workspace package provides the shared helpers:

- `captureSpans()`, `captureLogRecords()`, and `captureMetrics()` install
  in-memory OpenTelemetry providers and return what the code under test
  emitted. Create captures *before* the code under test acquires its
  tracers or meters.
- `silentLogger` is an `ILogger` stub for constructing pieces.
- `waitUntil(condition)` polls with a timeout, for integration tests.
- `snapshotEnv(prefixes)` removes and later restores environment variables.
- `connectionPool(factory)` tracks connections for one-call teardown.

To test a service, pass fake repositories and gateways. The tag integration
suite shows how to combine a real repository with a fake Discord gateway.

To test a base class through a piece, use the two helpers in
`test/helpers.mts`. `installFakeApp(overrides)` sets `container.app` to an
open work scope with real flags, gates, experiments, and premium, an
application with no [icon emojis](/development/pieces/#icons), plus whatever
fake services you pass. `loaderContext(name, store)` builds the context for
the piece constructor. Call the piece's Sapphire entry point
(`chatInputRun`, `run`), which the base class owns.

Integration test files share one Redis and flush it between tests, so
Vitest runs test files serially. Don't move suites to parallel execution
without also isolating their state.
