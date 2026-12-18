---
title: Runtime flags and experiments
description: Typed OFREP flags, command and task gates, settings, and experiment telemetry.
sidebar:
  order: 6
---

WildBeast uses [OpenFeature](https://openfeature.dev/) for runtime policy, so
you can stop a feature, change a limit, move an operator command, or assign an
experiment variant without deploying the bot. An optional service implementing
the OpenFeature Remote Evaluation Protocol (OFREP) makes those decisions
remotely. Without one, every evaluation uses its in-code default.

Flags are operator-owned runtime controls. Persistent guild preferences
belong in the [database](/development/database/), and subscription benefits
belong in the
[premium tier and limit registries](/development/premium/). Don't model
either as a long-lived flag.

## Typed registry

`features/registry.mts` declares every gate, experiment, and setting.
A definition carries its type and safe default alongside the metadata needed
to maintain it:

```ts
'features.commands.booru': {
  kind: 'gate',
  type: 'boolean',
  defaultValue: true,
  surface: 'command',
  description: 'Whether /booru may run',
  owner: 'discord',
  targets: ['environment', 'guild', 'user', 'tier', 'command'],
}
```

TypeScript infers `FlagKey`, `GateFlagKey`, `ExperimentFlagKey`,
`SettingFlagKey`, and each experiment's variant type from this object.
Feature code can't evaluate a misspelled key or return an undeclared
variant. Temporary definitions can set an ISO `expiresAt` date. A worker
warns at boot once that date passes, so rollout flags don't become permanent
configuration by accident.

Numeric premium overrides stay defined by the typed
[limit registry](/development/premium/#limit-registry). Their OFREP keys
follow the same catalog convention: the limit `tags.maxPerGuild` is
evaluated as `limits.tags.maxPerGuild`.

## Flag service

Each shard worker owns one `FeatureFlags` instance (`features/flags.mts`),
built by the runtime with the configured provider and reachable from pieces
as `this.container.app.flags`. It exposes one method per registry kind
(`enabled` and `gate` for gates, `experiment`, `setting`, `limit`) and
attaches the worker's base context (`environment`, `clusterId`, `shardId`)
to every evaluation. No other module in the app calls OpenFeature.

A cache and a circuit breaker limit how long an interaction waits for a
flag:

- The service reuses each flag and context resolution for
  `WILDBEAST_OFREP_CACHE_TTL` seconds (default 30, or `0` to evaluate every
  time), and concurrent evaluations of the same flag and context share one
  in-flight request. Remote changes take up to the TTL to reach every
  worker. Cached answers appear in the evaluation metrics with source
  `cache`.
- An evaluation times out after two seconds and falls back to the in-code
  default, but during an outage every uncached flag and context would wait
  for that timeout. After three consecutive provider failures the service
  stops calling the provider for thirty seconds, serves the last good value
  when it has one, and otherwise serves the in-code default. A missing flag
  (`FLAG_NOT_FOUND`) doesn't count as a provider failure, so it never trips
  the breaker.

## Enabling remote evaluation

Point `WILDBEAST_OFREP_URL` at any service implementing OpenFeature's
[Remote Evaluation Protocol](https://openfeature.dev/specification/appendix-c/).
Set `WILDBEAST_OFREP_TOKEN` as well when the service expects a bearer token.
With no provider configured, evaluations use the in-code defaults. If a
configured provider fails, evaluations use a cached value or the in-code
default, as described in [Flag service](#flag-service).

Registry keys separate their segments with dots, which some services don't
accept in a flag key. Set `WILDBEAST_OFREP_KEY_SEPARATOR` to the character
the service uses instead. With `-`, which is what Flipt needs, the bot
requests `features-commands-ping` for `features.commands.ping` and
`limits-tags-maxPerGuild` for `limits.tags.maxPerGuild`. Only the request
changes: the registry, the evaluation cache, metrics, and Sentry keep the
dotted key. Create every flag in the service under its translated key. A
flag the service doesn't have evaluates to its in-code default.

`CommandGates.flagContext` builds the targeting context for interaction
evaluations from the interaction's premium subject:

| Attribute | Value |
| --- | --- |
| `targetingKey` | The guild id, or the user id in DMs. |
| `guildId` / `userId` | The guild and invoker, when applicable. |
| `tier` | The best tier the invoker or guild holds, for targeting only. |
| `command` / `subcommand` | The application command being handled. |
| `shardId` / `clusterId` | The worker serving the interaction, when known. |
| `environment` | `NODE_ENV`, defaulting to `development`. |

Scheduled tasks use `task:<name>` as the targeting key and send `task`,
`environment`, and the available worker identity.

## Command and task gates

Every command has a default-on boolean key named
`features.commands.<piece-name>`. The command base classes attach the
`Feature` precondition, so a false evaluation keeps the slash command
registered but replies with a localized "temporarily unavailable" message.
The same `CommandGates` service gates autocomplete and components, because
Sapphire doesn't run preconditions for them. A disabled command returns no
choices, and its buttons answer with the same denial.

`CommandGates` (`features/gates.mts`) checks two requirements in one
evaluation: whether the flag is on, and whether the invoker's or guild's tier
satisfies the command's premium requirement. Preconditions, autocomplete,
component handlers, and the denial reply all read from that one evaluation,
so a feature denial takes precedence over a premium denial across all
interaction types.

Scheduled tasks use `features.tasks.<piece-name>`. A false value skips the
task body inside its normal trace and Sentry cron check-in. The check-in
still reports success, so Sentry raises no missed-cron alert, and the flag
evaluation metrics show that the gate resolved disabled.

Adding a command or task requires adding its key to the registry. The
structure test loads every compiled piece and fails when a piece has no
matching gate.

Code that handles interactions outside a gated Sapphire piece needs a
standalone gate. `features.tags.guildCommands` is the worked example.
Promoted guild tag commands arrive as unknown chat input interactions, so
the listener executing them evaluates that key itself before rendering
anything.

## Settings

A setting is a free-form string an operator tunes at runtime with no fixed
variant list. The registry declares it with `kind: 'setting'` and an in-code
default:

```ts
'operators.commandGuilds': {
  kind: 'setting',
  type: 'string',
  defaultValue: '',
  description: 'Comma-separated guild ids where operator commands are placed',
  owner: 'platform',
  targets: ['environment'],
}
```

`operators.commandGuilds` is the only setting today. The
`operatorCommandReconcile` task reads it, merges it with
`WILDBEAST_OPERATOR_GUILD_IDS`, and places every
[operator command](/development/pieces/#operator-commands) in exactly those
guilds, so you can add a support server without a restart.

## /flags operator command

Use `/flags` to inspect registered flags and their evaluated values from
Discord. It's an operator command, so it exists only in the guilds listed
in `WILDBEAST_OPERATOR_GUILD_IDS` and `operators.commandGuilds`, only server
admins see it there, and only the owners in
[`WILDBEAST_OWNER_IDS`](/self-hosting/configuration/#commands) can run it
(unset denies everyone).

`/flags list` evaluates every registered gate, experiment, and setting plus
every `limits.*` flag with the invoking interaction's context. It shows
each key with its value, evaluation source (`default`, `provider`, `cache`,
`error`), and expiry, and lists expired flags in a warning section on top.
The optional `kind` option narrows the list. `/flags inspect key:<key>`
shows one flag in full: definition metadata, default, variants, and any
evaluation error.

The `discord_feature_flags_expired` gauge also counts expired flags, so
you can monitor them and alert on them between restarts.

## Experiments

An experiment is a string flag whose allowed variants live in the registry:

```ts
'experiments.tags.notFoundReply': {
  kind: 'experiment',
  type: 'string',
  defaultValue: 'suggestion',
  variants: ['plain', 'suggestion'],
  surface: 'command',
  description: 'Whether a missing tag reply includes a suggestion',
  owner: 'discord',
  targets: ['environment', 'guild', 'user', 'tier', 'command'],
  expiresAt: '2027-01-31',
}
```

Resolve it at the point where the user is exposed, with the context the
gates build for the interaction:

```ts
const app = this.container.app
const variant = await app.experiments.variant(
  'experiments.tags.notFoundReply',
  app.gates.flagContext(subjectFromInteraction(interaction), {
    command: this.name,
    subcommand: interaction.options.getSubcommand(false) ?? undefined,
  }),
)

if (variant === 'suggestion') {
  // Build the suggestion reply.
}
```

The default variant must preserve current behavior. `Experiments` replaces
a provider value not listed in `variants` with that default and records the
exposure with an `invalid` source.

The command and task base classes open an experiment outcome scope around
each run. The first read of an experiment records one exposure, and repeated
reads in the same run reuse that assignment without another OFREP call.
Concurrent reads share the pending evaluation as well. Nested runs use the
outer operation's assignment and outcome scope. Separate operations stay
isolated even when they run concurrently. When the operation finishes, every
exposed experiment receives a technical `success` or `error` outcome. These
outcomes measure runtime health by variant. Record product-specific
conversions as separate events at their conversion point.

`experiments.run(operation, work)` completes from the returned promise:
fulfillment records success, and rejection records error and rethrows.
Sapphire's subcommand dispatcher catches mapped-method errors and emits
events instead of rejecting. Its wrapper passes `'event'` as the third
argument, and the subcommand success/error listeners call
`completeFromEvent(outcome)`. With `'event'`, fulfillment records nothing.
An uncaught dispatcher error still records an error.

Only the first completion counts. Scopes owned by a returned promise ignore
event completion. If an assignment is still pending when an operation
completes, the scope records its outcome once the assignment resolves.

## Observability and tests

Every evaluation reports its key, kind, source, duration, and boolean state
to OpenTelemetry. Experiment exposures and outcomes are separate counters.
See the
[metrics reference](/self-hosting/metrics/#runtime-flags-and-experiments).
Sentry error events also carry the flags evaluated in their isolated command
scope.

Use OpenFeature's `InMemoryProvider` in unit tests to exercise targeting
without running an OFREP service. Construct a `FeatureFlags` with it, call
`open()`, and pass the instance to the service under test. Cover the in-code
default, each behavior branch, invalid remote values, and success or error
outcome attribution. `experiments.test.ts` uses `captureMetrics()` to verify
exported exposures and outcomes, and `tagCommand.test.ts` exercises completion
through Sapphire's subcommand dispatcher and the application listeners.
