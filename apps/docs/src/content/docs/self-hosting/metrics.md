---
title: Metrics reference
description: WildBeast metrics for commands, premium, runtime health, and shard coordination.
sidebar:
  order: 9
---

WildBeast exports all metrics over OTLP once you configure an endpoint (see
[Telemetry](/self-hosting/telemetry/)). Durations are histograms in
seconds with bucket boundaries from 0.05 to 60. A handful of rare,
per-event measurements (guild joins and leaves, rate-limit waits) go to
[Sentry metrics](/self-hosting/telemetry/#sentry) instead and are not
listed here.

## Commands and interactions

Shard workers emit these metrics (`service.name = @thesharks/discord`).

| Metric | Type | Labels |
| --- | --- | --- |
| `discord_commands_total` | counter | `command`, `shard_id`, `scope` |
| `discord_command_errors_total` | counter | `command`, `shard_id`, `scope` |
| `discord_command_duration_seconds` | histogram | `command`, `shard_id`, `scope` |
| `discord_command_denied_total` | counter | `command`, `identifier`, `shard_id`, `scope` |
| `discord_context_commands_total` / `discord_context_command_errors_total` / `discord_context_command_duration_seconds` | — | as above |
| `discord_button_interaction_total` / `discord_button_duration_seconds` | — | `custom_id`, `shard_id`, `scope` |
| `discord_select_menu_interaction_total` / `discord_select_menu_duration_seconds` | — | `custom_id`, `shard_id`, `scope` |
| `discord_modal_submit_total` / `discord_modal_submit_duration_seconds` | — | `custom_id`, `shard_id`, `scope` |
| `discord_autocomplete_interaction_total` / `discord_autocomplete_duration_seconds` | — | `command`, `shard_id`, `scope` |
| `discord_guild_tag_command_promotions_total` | counter | `action` (`promote`, `demote`), `trigger` (`command`, `reconcile`, `tagDelete`, `orphanCleanup`) |
| `discord_guild_tag_command_executions_total` | counter | `outcome` (`success`, `renderError`, `emptyOutput`, `orphaned`) |

`scope` is `guild` or `dm`, and `identifier` is the precondition that denied
the command. Component `custom_id` labels use the prefix before the first
`:` to limit the number of distinct label values. Commands with subcommands
add a `subcommand` label to the command counters and the duration histogram.
Command durations also carry `duration_scope="interaction"`, which marks
them as measured from the moment Discord created the interaction.

## Runtime flags and experiments

Flag keys and experiment variants come from the bounded
[typed registry](/development/features/#typed-registry). User and guild
ids are targeting context and never metric labels.

| Metric | Type | Labels |
| --- | --- | --- |
| `discord_feature_flag_evaluations_total` | counter | `flag`, `kind` (`gate`, `experiment`, `setting`, `limit`), `source` (`default`, `provider`, `cache`, `error`), and `state` for boolean gates |
| `discord_feature_flag_evaluation_duration_seconds` | histogram | same as the evaluation counter |
| `discord_experiment_exposures_total` | counter | `experiment`, `variant`, `source` (`default`, `provider`, `cache`, `error`, `invalid`) |
| `discord_experiment_outcomes_total` | counter | `experiment`, `variant`, `outcome` (`success`, `error`), `operation_kind`, `operation` |
| `discord_feature_flags_expired` | gauge | `scope` |

An exposure is recorded once per experiment per command/task run, even if the
assignment is read more than once. An outcome records only whether the run
succeeded or threw an error. The expired gauge counts registry entries past
their `expiresAt` date, so a forgotten temporary flag shows up on dashboards
instead of only in a boot log line.

## Gateway and sessions

These track the websocket connections: traffic, lifecycle events, and the
identify rate limit budget.

| Metric | Type | Labels |
| --- | --- | --- |
| `discord_gateway_events_total` | counter | `type` (dispatch name or opcode), `shard_id` |
| `discord_shard_ready_total` / `_reconnect_total` / `_resume_total` | counter | `shard_id` |
| `discord_shard_disconnect_total` | counter | `shard_id`, `close_code`, `clean` |
| `discord_websocket_latency_seconds` | gauge | — |
| `discord_identifies_total` | counter | `bucket` |
| `discord_identify_wait_seconds` | histogram | `bucket` |
| `discord_rest_rate_limited_total` | counter | `route`, `method`, `global` |

`discord_shard_resume_total` counts sessions a shard worker resumed after
its connection dropped. A handoff between clusters identifies instead, so it
shows up in `discord_shard_ready_total` and `discord_identifies_total`.

## Errors and process health

These metrics track Discord API errors, uncaught exceptions, and process
resource use.

| Metric | Type | Labels |
| --- | --- | --- |
| `discord_warnings_total` / `discord_errors_total` | counter | — / `error_type` |
| `framework_errors_total` | counter | `source`, `piece` |
| `process_uncaught_exception_total` | counter | `origin`, `error_name` |
| `process_unhandled_rejection_total` | counter | `error_name` |
| `discord_bot_uptime_seconds` | gauge | — |
| `discord_bot_memory_usage_bytes` | gauge | `type` (`heap_used`, `heap_total`, `rss`) |
| `discord_bot_cpu_seconds` | counter | `type` (`user`, `system`) |
| `discord_guilds_total` / `discord_guild_member_total` / `discord_channels_total` | gauge | — |

The runtime instrumentation emits the Node runtime metrics
(`nodejs.eventloop.*`, `v8js.gc.*`, `v8js.memory.heap.*`).

## Scheduled tasks

These track recurring background work and the BullMQ queue backing it. A
`deferred` status means a worker is stopping and left the job for a retry on
its queue. It isn't a failure. Each worker reports its own queue's counts.

| Metric | Type | Labels |
| --- | --- | --- |
| `discord_tasks_total` | counter | `task`, `status` (`success`, `error`, `deferred`) |
| `discord_task_duration_seconds` | histogram | `task`, `status` |
| `bullmq_queue_size` / `_active` / `_waiting` / `_delayed` / `_failed` / `_completed` | gauge | `queue_name` |

## Premium and tags

These track the [entitlement mirror](/development/premium/#entitlement-mirror)
and the repair of
[promoted tag commands](/development/premium/#promoted-tag-commands-and-entitlement-lapse).
The worker that owns shard 0 emits the two entitlement counters.

| Metric | Type | Labels |
| --- | --- | --- |
| `discord_entitlement_reconcile_total` | counter | `result` (`completed`, `superseded`) |
| `discord_entitlement_backfill_errors_total` | counter | `outcome` (`retry`) |
| `discord_guild_tag_reconcile_deferred_total` | counter | `reason` (`stale-mirror`, `policy-error`) |
| `discord_premium_limit_override_fallbacks_total` | counter | `key` (the limit, such as `tags.maxPerGuild`) |

A `superseded` snapshot was overtaken by a concurrent gateway update, and
the next run retries it. A `retry` error means the snapshot failed and the
task queue runs it again. A deferred reconciliation left over-cap
promotions in place. `stale-mirror` counts a mirror that wasn't fresh, a
limit override that failed to evaluate, and a repair started by a command.
`policy-error` means the guild's cap couldn't be resolved. A limit override
fallback means a
[remote limit override](/development/premium/#remote-limit-overrides) was
adjusted or rejected as invalid.

## Cluster manager

Cluster managers emit these metrics
(`service.name = @thesharks/discord-manager`).

| Metric | Type | Labels |
| --- | --- | --- |
| `discord_manager_shard_up` | gauge | `shard_id` |
| `discord_manager_shard_launches_total` / `_deaths_total` / `_errors_total` | counter | `shard_id` |
| `discord_cluster_members` | gauge | — |
| `discord_cluster_desired_shards` | gauge | — |
| `discord_cluster_shard_handoffs_total` | counter | `direction` (`acquired`, `released`, `lost`) |
| `discord_cluster_coordination_errors_total` | counter | — |
| `discord_cluster_fenced` | gauge | — |
| `discord_cluster_epoch` / `discord_cluster_epoch_parked` | gauge | — |

Start with alerts for: `discord_manager_shard_up == 0` for any shard,
`discord_cluster_fenced == 1`, a rising
`discord_cluster_coordination_errors_total`, and
`discord_rest_rate_limited_total{global="true"}`.
