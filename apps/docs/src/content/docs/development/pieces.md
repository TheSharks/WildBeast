---
title: Writing pieces
description: Adding commands, listeners, and scheduled tasks.
sidebar:
  order: 3
---

Commands, listeners, interaction handlers, and scheduled tasks are all
Sapphire pieces. These are classes the framework discovers and loads from
their directories. Add a file to the matching directory, then register a
[runtime gate](/development/features/#command-and-task-gates) if the piece
is a command or scheduled task. For step-by-step recipes, see the
[command cookbook](/development/command-cookbook/).

Follow these project conventions when adding a piece:

- Commands, scheduled tasks, and gated component handlers extend an app base
  class, not Sapphire's directly. The base class owns Sapphire's entry point
  (`chatInputRun`, `autocompleteRun`, or `run`) and calls the method you
  implement (`chatInput`, `autocomplete`, or `execute`). Before it does, it
  admits the run through the runtime, captures it as a span with an isolated
  Sentry scope, and checks the piece's gate. Never define the Sapphire entry
  point in your piece, because that skips all of this and the
  [structure test](/development/testing/) fails.
- A piece's name defaults to its file name, and names must be unique.
  Sapphire silently unloads a piece whose name collides with one already
  loaded. A file that exports more than one piece, as several listener files
  do, must give each an explicit `name` in `@ApplyOptions`. Otherwise they
  all take the file name, and only the last one stays loaded. The structure
  test asserts that every exported piece registers and catches name
  collisions.
- Every command and task has a typed runtime gate. Add
  `features.commands.<name>` or `features.tasks.<name>` to the flag
  registry. The structure test fails when it's missing.

## Commands

Extend `AppCommand` from `structures/command.mts`. Describe the command in
`registerApplicationCommands` as you would in Sapphire, and implement
`chatInput` for the body. A command with autocompleted options also
implements `autocomplete`, and one that registers a context menu implements
`contextMenu`. `AppSubcommand` has the same two hooks, so a subcommand group
can own a context menu as well, as `/tag` does with **Save as tag**. The base class runs each of them inside a span named
`discord.command.<name>`, so any database or HTTP call inside nests
underneath.

```ts
import type { Command } from '@sapphire/framework'
import { applyLocalizedBuilder, resolveKey } from '@sapphire/plugin-i18next'
import { AppCommand } from '../structures/command.mjs'

export class PingCommand extends AppCommand {
  public override registerApplicationCommands(registry: Command.Registry) {
    registry.registerChatInputCommand((builder) => {
      applyLocalizedBuilder(
        builder,
        'commands/names:ping',
        'commands/descriptions:ping',
      )
    })
  }

  protected override async chatInput(
    interaction: Command.ChatInputCommandInteraction,
  ) {
    return interaction.reply(await resolveKey(interaction, 'commands/ping:success'))
  }
}
```

Commands live under `commands/`. User-facing strings come from i18next,
never inline (see [Localization](#localization)). Inside a command you reach
shared services through `this.container.app`: `tags`, `premium`,
`tagLimits`, `flags`, `gates`, `experiments`, and `config`. Services take
typed arguments (`bigint` ids, a `TagActor`), never the interaction itself.
The command maps interaction fields to those arguments and the service's
outcomes to replies.

A command with subcommands extends `AppSubcommand` from the same module,
built on `@sapphire/plugin-subcommands`. Declare the mapping from subcommand
name to method with `@ApplyOptions`. The base class admits, traces, and
gates the run as `AppCommand` does, and records the matched subcommand on
the span. The tag command is the pattern to copy. The subcommands plugin
owns `chatInputRun` there and the base class wraps its dispatch, so the
mapped methods are the bodies.

Two options on the piece change how a command is gated and placed:

| Option | Effect |
| --- | --- |
| `premium: { tier, scope }` | Requires a subscription. The base class appends the `Premium` precondition and registers the requirement with the shared gates, so autocomplete and components are covered too. See [Gating commands](/development/premium/#gating-commands). |
| `scope: 'operator'` | Places the command only in operator guilds and restricts it to owners. See [Operator commands](#operator-commands). |

### Operator commands

Commands meant for the bot's operators, such as `/flags`, declare
`scope: 'operator'`. Nothing else changes in the piece, which still
describes its command in `registerApplicationCommands`. The base class then:

- Keeps the command out of Sapphire's registries, so it's never registered
  globally or in the development guild.
- Appends the `OwnerOnly` precondition and restricts autocomplete to the
  owners in `WILDBEAST_OWNER_IDS`.
- Marks the command admin-only (`default_member_permissions: 0`), so only
  server admins see it in the picker.

The `operatorCommandReconcile` task places the captured definition in every
guild in `WILDBEAST_OPERATOR_GUILD_IDS` and the `operators.commandGuilds`
[runtime setting](/development/features/#settings), and removes it from
guilds that leave that list. Placement creates, edits, and deletes one
command at a time over REST, because a bulk overwrite would remove promoted
tag commands. It runs right after registries finish syncing and then hourly.
Members of other guilds never see the command.

### Registration

Never pass `idHints` or `guildIds` when registering, because the base
classes inject both. Ids Discord assigned on previous boots are loaded from
the database and stored again after every registry sync, so Sapphire updates
existing commands instead of recreating them. Registration targets the guild
from `WILDBEAST_DEV_GUILD_ID` when set (instant updates during development)
and is global otherwise.

A global command registers for every interaction context (servers, the
bot's DM, and other DMs) and for every
[installation context](/self-hosting/configuration/#installation-contexts)
the application has enabled. Don't set either on the builder unless the
command can't work somewhere. A command that calls `setContexts` or
`setIntegrationTypes` keeps its own choice. Guild commands have no
contexts, so none are sent in the development guild.

A command run from a user install, outside the servers the bot is in,
gets less from Discord:

- `interaction.guild` and `interaction.channel` are `null`. Use
  `interaction.guildId`, `interaction.channelId`, and `interaction.context`.
- `interaction.member` and `options.getMember()` return the raw API member,
  not a `GuildMember`.
- The bot can't post in the channel later. Only replies to the interaction
  arrive.

## Message formatting

Replies are plain text or
[Components V2](https://docs.discord.com/developers/components/reference).
Embeds are the previous generation of message formatting, so don't use
`EmbedBuilder` in new code. A reply that is one sentence, such as a
confirmation or a refusal, stays plain text. A reply with several facts, an
image, or buttons is a card: one `ContainerBuilder` sent with the
`IsComponentsV2` flag.

```ts
import { ContainerBuilder, MessageFlags, TextDisplayBuilder } from 'discord.js'
import { field, footnote } from '../utils/layout.mjs'

const container = new ContainerBuilder().addTextDisplayComponents(
  new TextDisplayBuilder().setContent(
    ['## Heading', field('Created', created, 'created')].join('\n'),
  ),
  new TextDisplayBuilder().setContent(footnote('Powered by Example')),
)

await interaction.reply({
  components: [container],
  flags: MessageFlags.IsComponentsV2,
  allowedMentions: { parse: [] },
})
```

A Components V2 message can't carry `content` or `embeds`, so clear both
when editing an acknowledged reply into one. The flag can't be removed from
a message once set. A message holds at most 40 components and 4,000
characters of text.

### Card layout

Discord publishes
[button guidelines](https://docs.discord.com/developers/components/reference#button-design-guidelines)
and no layout guide, so these are WildBeast's own rules. Each one drops a
decoration that carries no information.

| Part | Rule |
| --- | --- |
| Heading | One `##` heading that names the card's subject. Use `###` when the heading is a sentence, such as a trivia question. |
| Small text | Metadata and attribution go through `footnote`, which joins its parts with a middle dot. Don't use other text sizes. |
| Rows | Write a labelled fact with `field(label, value, icon)`. In one list, give every row an icon or give none. Keep a row short enough to fit one line on a phone. |
| Icons | An icon marks a row, a verdict, or a button. Don't put one in a heading or next to another icon. |
| IDs | Put an ID in inline code in the footnote. Tapping inline code copies it on mobile. |
| Accent color | Set one only when the color is data or status: a role's color, a cover's color, or red for an error. |
| Separators | Add one between two kinds of information in a card, such as the current weather and the forecast. The gap between two text displays separates everything else. |
| Images | Use a section with a thumbnail when the image accompanies the text, and a media gallery when the image is the answer. Put only the heading beside a thumbnail when rows follow, so the rows keep the full width. Set the media description when you have alt text. |
| Buttons | Buttons are `Secondary`, and links out of Discord are `Link` buttons. Use `Primary` for the one main action of a card, and `Danger` only for an action that deletes the user's data. Icon-only buttons are for previous, next, shuffle, refresh, and close. |

Cards render differently on desktop and mobile and in the light and dark
themes, so look at a new card in each before you commit it. `/weather` in
`integrations/weather.mts` and `/userinfo` in `commands/userinfo.mts` are
worked examples, and `sendErrorReport` in `telemetry/error-reply.mts` shows
a status accent.

## Icons

Replies and buttons use the icons in `emojis/catalog.mts`, not Unicode
emojis. Each one is a [Tabler](https://tabler.io/icons) outline icon drawn
in one grey, `#80848e`, which has a contrast of at least 3:1 against
Discord's light, dark, and black backgrounds. The bot uploads them to the
application as
[application emojis](https://docs.discord.com/developers/resources/emoji),
which work in every server, DM, and installation context.

```ts
import { ButtonBuilder, ButtonStyle } from 'discord.js'
import { buttonIcon, icon } from '../emojis/icon.mjs'

const stats = `${icon('upvote')} ${score}`
const refresh = new ButtonBuilder()
  .setCustomId('refresh:cat')
  .setStyle(ButtonStyle.Secondary)
  .setEmoji(buttonIcon('refresh'))
```

`icon` returns the emoji as message text and `buttonIcon` returns what
`setEmoji` takes. Both return the icon's Unicode `fallback` while the
application doesn't have the emoji, so a reply never waits for an upload.
Put the icon in the code and the words in the string file. An icon inside
a string is one a translation can drop.

To add an icon:

1. Find it on [tabler.io/icons](https://tabler.io/icons) and add an entry
   to `ICONS`. Name it for what it means (`upvote`, not `thumbUp`), and
   give it the Tabler name and a Unicode fallback.
2. Run `pnpm --filter @thesharks/discord emojis`. It draws
   `src/emojis/icons/<tabler name>.png` and deletes the PNGs the catalog no
   longer lists.
3. Commit the PNG with the catalog change.

The `emojiSync` task uploads missing icons as `wb_<tabler name>` when the
worker that owns shard 0 boots, and once a day after that. It never
replaces or deletes an emoji, so pointing an entry at a different Tabler
icon uploads a new emoji and leaves the old one on the application.
An icon whose PNG is missing stays on its Unicode fallback, and the task
logs the failed upload. In tests, `installFakeApp` gives the application no
emojis, so every icon is its fallback.

Tabler Icons are MIT licensed. The generator copies Tabler's license to
`src/emojis/icons/LICENSE`, and the build ships it next to the PNGs.

## Interaction handlers

Component and modal handlers (buttons, select menus, submitted forms) extend
`GatedCommandInteractionHandler` from `structures/interactionHandler.mts`
and name the command that owns the component. Implement `parse` as in
Sapphire and `execute` for the body. The base class owns `run`. A user can
click a button long after its command ran, so the command's preconditions
can't protect it. The base class re-checks the command's gate and premium
requirement through the shared gates, admits the run through the runtime,
and answers with a localized denial when the command is disabled. When the
body can fail after deferring, catch the failure and call
`editReplyTryAgain` from `utils/replies.mts`. The `close` button handler,
which only removes buttons from an existing message, extends Sapphire's
`InteractionHandler` directly.

## Errors and denials

The listeners in `listeners/reporting/` answer the user when a command fails
or a precondition denies it, so pieces don't build those replies themselves.

- A command that throws is counted in `discord_command_errors_total` and
  captured in Sentry on an isolated scope. The user receives a generic
  message with an error code. The code is the Sentry event id, and the
  worker logs it next to the full error.
- A denied command is counted in `discord_command_denied_total` with the
  identifier of the precondition that denied it. Cooldowns and the
  `Feature`, `Premium`, and `OwnerOnly` preconditions have localized replies
  under `system/errors`. A premium denial adds a purchase button when a
  matching SKU is configured, and its scope explanation is English-only
  today. Any other precondition's message is sent as written. When you add a
  precondition, add a `system/errors` key and a branch in `describeDenial`
  (`listeners/reporting/commandDenied.mts`), and update the precondition
  list the structure test expects. A precondition can set `silent: true` in
  its error context to deny without a reply.
- Errors from listeners, interaction handlers, and command registration are
  counted in `framework_errors_total` and captured in Sentry. They produce
  no reply, which is why interaction handlers
  [catch their own failures](/development/command-cookbook/#add-a-button).

## Listeners

Listeners extend Sapphire's `Listener` directly. Set the `event` and, when
listening to something other than the client, the `emitter`. A string
emitter resolves against the client, so `'rest'` binds to `client.rest`.

```ts
import { ApplyOptions } from '@sapphire/decorators'
import type { ListenerOptions } from '@sapphire/framework'
import { Listener } from '@sapphire/framework'
import { RESTEvents } from 'discord.js'

@ApplyOptions<ListenerOptions>({ emitter: 'rest', event: RESTEvents.RateLimited })
export class RestRateLimitedListener extends Listener {
  public run(/* event payload */) {
    // ...
  }
}
```

Group listeners by purpose under `listeners/`. Subdirectories organize the
files but do not affect how Sapphire loads them. Listeners that write to a
service (the entitlement event listeners, for example) run that write
through `this.container.app.work.run(...)` so draining waits for it. To emit
a metric, create the instrument from the shared `meter` in
`telemetry/meter.mts` at module scope and record inside `run`. The existing
metrics listeners are the pattern to copy.

## Scheduled tasks

Extend `AppScheduledTask` from `structures/task.mts` and set a schedule,
either an `interval` in milliseconds or a `pattern` (cron). Implement
`execute` for the body. The base class owns `run` and calls `execute` inside
a `discord.task.<name>` span. When the schedule is expressible as a Sentry
monitor (a cron pattern, or a whole-minute interval), it also reports
[cron check-ins](/self-hosting/telemetry/#sentry), so a run that never
happens alerts like one that throws.

```ts
import type { ScheduledTask } from '@sapphire/plugin-scheduled-tasks'
import { AppScheduledTask } from '../structures/task.mjs'

export class MetricsCollectionTask extends AppScheduledTask {
  public constructor(
    context: ScheduledTask.LoaderContext,
    options: ScheduledTask.Options,
  ) {
    super(context, { ...options, interval: 60_000 })
  }

  protected override execute() {
    // ...
  }
}
```

Each shard worker has a BullMQ queue on Redis. Recurring jobs run on every
worker unless they declare `requiresShard` (for example `requiresShard: 0`
for app-global maintenance). Only the worker that owns that shard registers
those schedules. A worker that is shutting down defers work for a retry on
its own queue, and the run counts as `status="deferred"` rather than an
error. When creating a one-off job, pass `TASK_JOB_OPTIONS` as
`customJobOptions` to include retries, because the plugin doesn't copy the
task's defaults for one-off jobs. Every task also needs a
`features.tasks.<name>` gate in `features/registry.mts`, which the structure
test enforces. Give the task's module augmentation entry a `never` payload
type if it takes no payload, matching the existing tasks.

## Localization

The bot resolves translated strings through [i18next](https://www.i18next.com/)
via `@sapphire/plugin-i18next`, and user-facing text is never hard-coded.
Translation files live under `languages/<locale>/`, addressed as
`namespace:key` where the namespace is the file path:

- `applyLocalizedBuilder(builder, 'commands/names:ping', 'commands/descriptions:ping')`
  localizes a command's name and description at registration.
- `resolveKey(interaction, 'commands/ping:success', { diff, ping })`
  resolves a string for a reply, filling in the `{diff}` and `{ping}`
  placeholders.

Strings are
[ICU messages](https://unicode-org.github.io/icu/userguide/format_parse/messages/),
read by the `i18next-icu` plugin. A placeholder takes single braces. A
string that counts something carries its plural forms itself:

```json
{
  "list": "{count, plural, one {# reminder} other {# reminders}} waiting:"
}
```

`#` prints the number, and the language's plural rules pick the form. Don't
write `reminder(s)`, because languages with more than two forms can't
translate it. To show a literal brace, wrap it in apostrophes: `'{'`. A
string that isn't a valid message is logged as a warning and shown as
written.

Add the English strings under `languages/en-US/`. Other locales are managed
through [Crowdin](https://crowdin.com/project/wildbeast). A locale-drift
test checks that every key used in the source exists in `en-US`.

Only `en-US` is committed. Pushing to `master` uploads the English strings
to Crowdin, and the image build downloads the finished translations into
`languages/` before compiling, so don't add other locales by hand. Git
ignores them. A source checkout runs in English unless you download them
yourself with the [Crowdin CLI](https://crowdin.github.io/crowdin-cli/) and
the `crowdin.yml` at the repository root.

## Before you commit

Run `pnpm build && pnpm test`. The structure test loads your compiled piece
through a real Sapphire store and fails if it doesn't register (a name
collision), if a listener has no resolvable emitter, if a command or task
has no gate, or if a piece lost its wrapper by not extending the app base
class.
