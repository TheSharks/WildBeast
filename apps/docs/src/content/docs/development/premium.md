---
title: Premium subscriptions
description: Discord entitlements, premium tiers, the limit registry, and the entitlement mirror.
sidebar:
  order: 7
---

WildBeast monetizes through [Discord's premium app
subscriptions](https://docs.discord.com/developers/monetization/overview).
Users buy a subscription inside Discord, and Discord issues an entitlement
that records the subscription. The bot maps it to a tier, which determines
the subscriber's limits and command access. The implementation lives in
`apps/discord/src/premium/`, including the shared limit registry.

Discord sells two kinds of subscription, and the framework supports both:

- A **user subscription** applies to the buyer in every guild and DM.
- A **guild subscription** benefits one guild and everyone acting in it.

An entitlement with a guild id is a guild subscription, and one without is
a user subscription. Configuration can label SKUs but never reclassifies
what a purchase grants. A guild subscription
never raises a user's own limits, and a user subscription never raises a
guild's.

## Tiers

Tiers are a closed type in `premium/model.mts`, and their order lives in
`premium/limits.mts`:

```ts
export type Tier = 'free' | 'premium'
export const TIERS: readonly Tier[] = ['free', 'premium']
```

`free` is the baseline everyone has, and an active entitlement for a
configured SKU grants `premium`. Adding a tier is one edit in each place.
The compiler then requires a value for the new tier on every limit in the
registry, so no cap can fall through to an accidental default.

## Configuration

Setting [`WILDBEAST_PREMIUM_SKUS`](/self-hosting/configuration/#premium)
turns premium on. It maps SKU ids from the developer portal's monetization
tab to tiers, as comma-separated `skuId:tier` or `skuId:tier:scope` entries:

```bash
WILDBEAST_PREMIUM_SKUS=1315790123456789:premium:guild
```

The optional scope (`user` or `guild`) states what kind of subscription the
SKU is sold as. Tier resolution never consults it. The scope exists so the
purchase button on a denial reply offers the SKU that matches the gate (see
[Gating commands](#gating-commands)). When the variable is unset, premium is
off. Everything runs at the free tier, and gated commands deny without a
purchase button. Malformed values fail
[validation](/self-hosting/configuration/#validation-behavior) at boot. The
parsed catalog is part of `AppConfig` (`premiumSkus` for tier resolution,
`premiumCatalog` for upsells).

## Limit registry

Every subscription-controlled cap lives in one typed table in
`premium/limits.mts`, keyed `<feature>.<limit>`:

```ts
const registry = {
  'tags.maxPerGuild': {
    description: 'Tags a guild may hold',
    scope: 'guild',
    values: { free: 50, premium: 500 },
  },
  'tags.maxPromotedPerGuild': {
    description: 'Tags a guild may promote to guild slash commands',
    scope: 'guild',
    values: { free: 2, premium: 25 },
  },
  'reminders.maxPerUser': {
    description: 'Reminders a user may have waiting',
    scope: 'user',
    values: { free: 10, premium: 100 },
  },
} as const satisfies Record<string, LimitDefinition>
```

Each limit declares whose subscription raises it:

| Scope | Meaning |
| --- | --- |
| `user` | Only the invoker's own subscription counts. |
| `guild` | Only the current guild's subscription counts. DMs get the free tier. |

Enforcement never reads the registry directly. Services receive a limits
interface and request the cap they need. `PremiumTagLimits`
(`premium/tag-limits.mts`) is the implementation the tag service uses:

```ts
// Inside TagService.create; the actor carries the interaction's grants.
const limit = await this.limits.forActor(actor, 'tags')
return this.repository.withGuild(actor.guildId, async (tags) => {
  if ((await tags.count()) >= limit) return { kind: 'limit', limit }
  // ...
})
```

`forActor` resolves the guild's tier from the grants Discord attached to the
interaction, looks the value up, applies any
[remote override](#remote-limit-overrides), and validates the resulting cap.
The count and the insert happen under the guild's advisory lock, so concurrent
requests can't overshoot the cap. Adding a new limit is two steps: add the
registry entry, then ask for it at the enforcement site.

`reminders.maxPerUser` is the one user-scoped limit. `ReminderService`
receives a function that resolves it from the invoker's own grants, so the
cap follows the user into DMs and other servers. It applies when a reminder
is created. A subscription that lapses leaves waiting reminders alone.

## Upselling when a limit is hit

A limit-reached reply offers the upgrade that raises the cap.
`premium/upsell.mts` builds the purchase button and takes the SKU catalog
as an argument:

```ts
import { upsellForLimit } from '../premium/upsell.mjs'

const subject = subjectFromInteraction(interaction)
return interaction.reply({
  content: limitReachedMessage,
  components: upsellForLimit(
    this.container.app.config.premiumCatalog,
    'tags.maxPerGuild',
    tierForSubject(this.container.app.premium, subject, 'guild'),
    subject.guildId,
  ),
})
```

`upsellForLimit` returns a premium-style button for the SKU granting the lowest
tier with a higher cap. It returns `undefined`, and the reply stays
informational, when no applicable upgrade is available: the subject already
holds the best applicable tier, no higher tier raises this cap, or no
purchasable SKU is configured. The same rule keeps a premium guild at its
premium cap from ever seeing a purchase button, and keeps guild SKUs out of DM
replies.

The whole-command variant, `premiumUpsellComponents(catalog, tier, scope,
guildId)`, backs the `Premium` precondition's denial reply and takes the
target tier directly.

## Resolving tiers

With an interaction at hand, resolution is synchronous and needs no
database, because Discord attaches every applicable active entitlement (the
invoker's user subscriptions and the guild's subscriptions) to each
interaction. `premium/interaction.mts` turns that into a subject:

```ts
const subject = subjectFromInteraction(interaction)
// { userId, guildId, grants }

tierForSubject(premium, subject, 'user')  // the invoker's own subscriptions
tierForSubject(premium, subject, 'guild') // the current guild's subscriptions
tierForSubject(premium, subject, 'any')   // the best of either
```

Use `any` for flag targeting, display, or commands that accept either
subscription type. Limits always use their declared `user` or `guild` scope,
so a user subscription cannot raise a guild cap.

Outside interactions (scheduled tasks, background repair), there's no
interaction to read grants from. `PremiumService.forBackground(scope, id)`
answers from the [entitlement mirror](#entitlement-mirror) instead, and
returns these fields:

| Field | Meaning |
| --- | --- |
| `tier` | The tier the mirror grants right now. |
| `freshness` | `fresh`, `stale`, `never-synced`, or `invalid-clock`, judged from the last completed full snapshot. |
| `mayRevoke` | `true` only when the snapshot is fresh. An expired or deleted row is not proof that a different grant is absent. |
| `validUntil` | When a fresh decision stops being fresh, so long-running work can re-check. |

The freshness window is 24 hours. Background code that removes something
from a guild (demoting over-cap promotions, for example) must check
`mayRevoke` first. A stale mirror does not provide enough evidence to revoke
access.

## Gating commands

Limits keep a feature usable on the free tier with a cap. To require a
subscription for a whole command, set `premium` on the piece:

```ts
@ApplyOptions<AppCommandOptions>({
  premium: { tier: 'premium', scope: 'guild' },
})
```

`tier` defaults to `premium` and `scope` to `any` (either kind of
subscription satisfies the gate). A `guild` gate always denies in DMs. The
base class appends the `Premium` precondition and registers the requirement
with the shared [gates](/development/features/#command-and-task-gates), so
autocomplete and component handlers for that command apply it too. When the
precondition denies, the reply listener answers with the localized
`system/errors:premium_required` message, a scope-aware explanation, and
(when a configured SKU matches the gate's scope) a premium-style button that
opens Discord's purchase flow.

## Entitlement mirror

Interaction-time checks never touch the database, but scheduled tasks have
no interaction to read entitlements from. For those, the `Entitlement`
[table](/development/database/#current-schema) mirrors Discord's
entitlements locally, and `EntitlementMirrorState` records the mirror's
revision and when the last full snapshot completed.

Two writers keep the mirror current:

- Listeners in `listeners/premium/entitlementEvents.mts` write every
  entitlement create, update, and delete the gateway delivers. Deletes
  (refunds, test cleanup) are soft, keeping the row's history and setting a
  `deleted` flag to match Discord's model.
- The `entitlementRefresh` task takes a full snapshot. It pages through
  every entitlement in the API (in both directions, because Discord's
  listing can start in the middle), then replaces the mirror in one
  transaction and records `completedAt`. It runs every six hours on the
  worker that owns shard 0, and the boot listener enqueues one run on every
  `ClientReady` event so a restart does not wait for the next interval.

A revision check prevents a snapshot from overwriting concurrent gateway
updates. Every change to the `Entitlement` table advances a revision counter
through a database trigger, and a snapshot commits only if the revision it
started from is unchanged. When a gateway event arrives mid-fetch, the
snapshot doesn't commit. It reports itself as superseded, and the next run
retries. Only a completed snapshot advances `completedAt`, and an empty
listing counts as completed, so the mirror of a bot with no subscribers
still counts as fresh. A failed or interrupted fetch leaves `completedAt`
unchanged.

A failed mirror write only degrades background checks until the next event
or snapshot, so sync failures log a warning instead of throwing.

:::note
For local testing, the developer portal can issue test entitlements to your
own account or guild. They arrive with no expiry (`startsAt` and `endsAt`
both null) and behave like any other entitlement.
:::

## Promoted tag commands and entitlement lapse

`/tag promote` creates guild slash commands up to the
`tags.maxPromotedPerGuild` cap. When a subscription expires, new promotions
use the lower cap, and nightly maintenance checks existing promotions.

Every promote or demote request first records a `TagCommandIntent` row.
`TagReconciler` in `tags/reconciler.mts` then updates Discord to match those
intents.

- New promotions use the current limit from the interaction's entitlements.
  A guild at or above that limit cannot promote another tag.
- Existing commands keep working until the nightly
  `guildTagCommandReconcile` task resolves the guild's cap through
  `forBackground`. If the mirror is fresh and the guild is over its cap, the
  reconciler demotes the newest promotions first until the guild is within
  its cap. If the mirror is stale, never synced, or unreadable, or the
  [remote override](#remote-limit-overrides) for the cap failed to evaluate,
  revocation waits and the run reports itself as deferred
  (`discord_guild_tag_reconcile_deferred_total`).
- Repairs that a command starts (`/tag promote`, `/tag demote`,
  `/tag delete`, or running a promoted command whose tag is gone) never
  revoke over-cap promotions. `reconcileGuild` only does so when called with
  `{ revoke: true }`, which the nightly task passes.

The nightly run also recreates missing commands, recovers registrations
whose responses were lost, and removes commands for deleted tags. It only
changes commands tracked by an intent.

## Remote limit overrides

You can override the registry values at runtime through the same
[typed OFREP runtime policy](/development/features/) used for gates and
experiments. When configured, every limit lookup evaluates `limits.<key>`:
the registry entry for `tags.maxPerGuild` becomes the flag
`limits.tags.maxPerGuild`, with the tier's registry value as its default.

Evaluations carry a context the service can target rules at:

| Attribute | Value |
| --- | --- |
| `targetingKey` / `guildId` | The guild whose cap is being resolved. |
| `userId` | The invoker, for interaction-time lookups. |
| `tier` | The already-resolved premium tier, so rules can treat premium guilds differently. |
| `environment` | `NODE_ENV`, so staging can run different numbers than production. |

Configure targeting rules in your OFREP service. With no provider or no matching
flag, the tier's registry value applies. During an outage, the
[flag service](/development/features/#flag-service) can reuse a cached value
or fall back to that default. Numeric overrides are rounded down to an integer.
If the result is outside 0 to 10,000, or the value is not a finite number, the
registry value applies. Adjusted or rejected values are logged and counted in
`discord_premium_limit_override_fallbacks_total`.

The runtime-policy
[metrics and Sentry
integration](/development/features/#observability-and-tests) report these
evaluations.
