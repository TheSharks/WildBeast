# @thesharks/discord

## 9.0.1

### Patch Changes

- [`1a3a705`](https://github.com/TheSharks/WildBeast/commit/1a3a705d21800573e3f53695307afd7d7277b21c) Thanks [@Dougley](https://github.com/Dougley)! - - Only shard 0's worker registers the application commands. Every worker used to
    overwrite the command list at startup, and all but two per 30 seconds waited
    on Discord's rate limit.
  - Shard workers take turns logging in, one every 2.75 seconds across the fleet.
    A fleet started at once no longer exceeds the limit on Discord's gateway
    information route.
  - Scheduled tasks that fire while a shard worker is still starting are deferred
    quietly. Each one used to log an error with a stack trace, and reminder
    delivery could report that its worker didn't own shard 0.
  - `Starting shard` logs at info level. Only a restart of a stopped shard warns.
  - The bot reports the Sentry release `wildbeast@<version>`, the name the release
    workflow registers, so events attach to that release and its source maps.

- [`bf6bee9`](https://github.com/TheSharks/WildBeast/commit/bf6bee997d75cdd0176ff27fca4b05b5c69e5ebc) Thanks [@Dougley](https://github.com/Dougley)! - Added `WILDBEAST_OFREP_KEY_SEPARATOR` for flag services whose keys can't contain
  dots. With `-`, which Flipt needs, the bot requests `features-commands-ping` for
  `features.commands.ping`. Metrics and Sentry keep the dotted key.

## 9.0.0

### Major Changes

- [#1239](https://github.com/TheSharks/WildBeast/pull/1239) [`e9618cb`](https://github.com/TheSharks/WildBeast/commit/e9618cb6888bb9a2f3001766e0ccf6f65d69c7ed) Thanks [@Dougley](https://github.com/Dougley)! - WildBeast 9 is a ground-up rewrite in TypeScript on [Sapphire](https://www.sapphirejs.dev/) and discord.js, replacing `detritus-client`. It isn't a drop-in upgrade. Treat it as a fresh installation and follow [Upgrading from v8](https://wildbeast.guide/self-hosting/upgrading-from-v8/).
  
  - Node.js 26 or later and pnpm are required.
  - Redis is now required, even for a single cluster. It backs scheduled tasks and identify rate limiting. PostgreSQL is still required.
  - `DISCORD_TOKEN` replaces `BOT_TOKEN`, which still works as a legacy alias. Most other settings are new. See the [configuration reference](https://wildbeast.guide/self-hosting/configuration/).
  - Tags stay per server, but v8 tags aren't copied automatically. [Upgrading from v8](https://wildbeast.guide/self-hosting/upgrading-from-v8/#data) has the statement that copies them.
  - Guild counts are no longer posted to bot-listing sites. The v8 listing tokens (`TOP_GG_TOKEN`, `BOTS_GG_TOKEN`, and the others) are ignored.
  - Not carried over from v8: `/meme`, the Gelbooru source for `/booru`, and the avatar context menu action.

### Minor Changes

- [#1239](https://github.com/TheSharks/WildBeast/pull/1239) [`e9618cb`](https://github.com/TheSharks/WildBeast/commit/e9618cb6888bb9a2f3001766e0ccf6f65d69c7ed) Thanks [@Dougley](https://github.com/Dougley)! - Ported the v8 fun and utility commands: `/8ball`, `/advice`, `/booru`, `/cat`, `/dice`, `/dog`, `/info`, `/inspire`, `/invite`, `/ping`, and `/urbandictionary`.
  
  Added `/userinfo`, `/avatar`, `/serverinfo`, `/roleinfo`, `/remind`, `/coinflip`, `/choose`, `/rps`, `/trivia`, `/weather`, `/wikipedia`, `/define`, `/xkcd`, `/anime`, `/pokemon`, `/timestamp`, `/color`, and `/calc`, and a **Save as tag** message command.
  
  - Commands register for DMs, group DMs, and user installs when the application has User Install enabled. `/tag` and `/serverinfo` stay limited to servers the bot is in.
  - `/booru` searches e926, the safe-rated mirror of e621, and nothing else. The e621, Rule34, and Derpibooru searches from v8 are gone: the bot no longer returns adult content anywhere.
  - Command names, descriptions, and replies are localized. Translation strings are ICU messages, so plurals follow each language's rules.
  - Replies are cards with one layout, and their buttons and rows use grey icons drawn from Tabler Icons. The bot uploads the icons to the application as emojis at boot and shows Unicode emojis until they exist. Set `features.tasks.emojiSync` to `false` to stop the uploads.
  - `/remind` stores reminders in PostgreSQL. Apply migration `0013_reminders` before starting this version.

- [#1239](https://github.com/TheSharks/WildBeast/pull/1239) [`e9618cb`](https://github.com/TheSharks/WildBeast/commit/e9618cb6888bb9a2f3001766e0ccf6f65d69c7ed) Thanks [@Dougley](https://github.com/Dougley)! - Rebuilt tags on the new [TagScript](https://wildbeast.guide/tagscript/overview/) engine, so a tag can take arguments, do math, or pick a random reply.
  
  - Added `/tag list`, `/tag info`, and `/tag raw` alongside `/tag show`, `/tag create`, `/tag edit`, and `/tag delete`.
  - Added `/tag promote` and `/tag demote`, which turn a tag into a slash command of its own in your server, so members run `/hello` instead of `/tag show name:hello`.
  - Tag names are case-insensitive and autocomplete with fuzzy search.

- [#1239](https://github.com/TheSharks/WildBeast/pull/1239) [`e9618cb`](https://github.com/TheSharks/WildBeast/commit/e9618cb6888bb9a2f3001766e0ccf6f65d69c7ed) Thanks [@Dougley](https://github.com/Dougley)! - Added optional [premium subscriptions](https://wildbeast.guide/development/premium/) through Discord's app monetization. Map your SKUs to tiers with `WILDBEAST_PREMIUM_SKUS`. A subscribed server gets 500 tags instead of 50 and 25 promoted tags instead of 2. Premium is off when the variable is unset.

- [#1239](https://github.com/TheSharks/WildBeast/pull/1239) [`e9618cb`](https://github.com/TheSharks/WildBeast/commit/e9618cb6888bb9a2f3001766e0ccf6f65d69c7ed) Thanks [@Dougley](https://github.com/Dougley)! - Reworked [clustering](https://wildbeast.guide/self-hosting/clustering/). Each shard runs in a worker thread, and clusters coordinate identifies and shard ranges through Redis. In autonomous mode, clusters rebalance shards between themselves, size new fleets automatically, and move to a new shard total through a [rolling deploy](https://wildbeast.guide/self-hosting/resharding/).

- [#1239](https://github.com/TheSharks/WildBeast/pull/1239) [`e9618cb`](https://github.com/TheSharks/WildBeast/commit/e9618cb6888bb9a2f3001766e0ccf6f65d69c7ed) Thanks [@Dougley](https://github.com/Dougley)! - Added [OpenTelemetry](https://wildbeast.guide/self-hosting/telemetry/) traces, metrics, and logs, exported over OTLP (HTTP or gRPC) when `OTEL_EXPORTER_OTLP_ENDPOINT` is set.
  
  - Commands, scheduled tasks, and the cluster manager are traced, with metrics for shard lifecycle, guild churn, and rate limits.
  - Ships premade Grafana dashboards and alert rules, plus a runnable local stack with Tempo and Loki.
  - Added Sentry profiling, cron monitoring, event-loop block detection, and `SENTRY_RELEASE` metadata in Docker images.
  - Added a terminal dashboard with live metrics and logs, shown when the cluster manager runs in an interactive terminal. Control it with `WILDBEAST_TUI`.

- [#1239](https://github.com/TheSharks/WildBeast/pull/1239) [`e9618cb`](https://github.com/TheSharks/WildBeast/commit/e9618cb6888bb9a2f3001766e0ccf6f65d69c7ed) Thanks [@Dougley](https://github.com/Dougley)! - Added [runtime flags](https://wildbeast.guide/development/features/) through OpenFeature. An optional OFREP service can disable a command or task, change a limit, or assign an experiment variant without a deploy. Without one, every flag uses its in-code default. The owner-only `/flags` command shows the current evaluations.

- [#1239](https://github.com/TheSharks/WildBeast/pull/1239) [`01eee3f`](https://github.com/TheSharks/WildBeast/commit/01eee3f441476d6cba20cdcf2f898c97f57e834a) Thanks [@Dougley](https://github.com/Dougley)! - Added deployment tooling for containers.
  
  - `apps/discord/docker-compose.yml` runs the bot with PostgreSQL and Redis and applies database migrations before the bot starts.
  - `WILDBEAST_DISCORD_API_URL` sends Discord REST requests through a rate limit proxy such as `discordjs/proxy`, so every shard worker shares one view of Discord's rate limits.
  - `WILDBEAST_HEALTH_PORT` makes the cluster manager serve `/livez` and `/readyz` for container health checks. The image sets it to `8081`, and its `HEALTHCHECK` probes `/livez`.
  - The published image is signed with cosign and carries an SBOM and full build provenance. [Verifying an image](https://wildbeast.guide/self-hosting/running-in-production/#verifying-an-image) has the commands that check them.

### Patch Changes

- [#1239](https://github.com/TheSharks/WildBeast/pull/1239) [`40d9108`](https://github.com/TheSharks/WildBeast/commit/40d91087eb5e59009a276b6eebd0bb52f7ceb06a) Thanks [@Dougley](https://github.com/Dougley)! - Keep search queries inside inline code in no-results replies and remove unused
  Urban Dictionary interpolation. Normalize telemetry endpoints and TagScript fetch
  hostnames with linear scans so long slash or dot sequences cannot cause excessive
  regex backtracking.
- Updated dependencies [[`40d9108`](https://github.com/TheSharks/WildBeast/commit/40d91087eb5e59009a276b6eebd0bb52f7ceb06a), [`e9618cb`](https://github.com/TheSharks/WildBeast/commit/e9618cb6888bb9a2f3001766e0ccf6f65d69c7ed)]:
  - @thesharks/analytics@0.1.0
  - @thesharks/tagscript@0.1.0

## 8.1.0

### Minor Changes

- Added clustering: shards can be split across multiple processes, configured with `WILDBEAST_SHARDING_START`, `WILDBEAST_SHARDING_END`, and `WILDBEAST_SHARDING_TOTAL`.
- Added scheduled jobs, starting with an hourly job that posts guild counts to discord.bots.gg.
- Added the `/meme` command.
- Added Gelbooru, Rule34, and Derpibooru to the `/booru` command.
- The randomize button on paginated results stays enabled after the end of the list.

## 8.0.0

### Major Changes

- **This is a breaking change.** WildBeast is rewritten in TypeScript on top of `detritus-client`, replacing Eris. Node.js 14 or newer is required.
- All commands are now slash commands. Prefix commands are removed, along with the `BOT_PREFIX` setting.
- Added support for context menu actions, buttons, and select menus. The first context menu action shows a user's avatar, and long results are paginated with buttons.
- PostgreSQL is the only supported database, configured with `DATABASE_URL`. SQLite and knex are removed, and schema changes run through the new `migrations:up` and `migrations:down` scripts.
- Tags are rebuilt as `/tag create`, `/tag edit`, `/tag delete`, and `/tag show`, stored in PostgreSQL.
- Available commands: `8ball`, `advice`, `booru` (e621, with tag autocomplete), `cat`, `dice`, `dog`, `info`, `inspire`, `invite`, `ping`, `tag`, and `urbandictionary`.
- Removed the music, moderation, and Twitch commands, and `eval`, `say`, `fact`, `jpeg`, `leetspeak`, `stroke`, and `xkcd`.
- Docker images are published to the GitHub Container Registry instead of GitHub Packages.
- Sentry reporting now includes PostgreSQL query tracing.
- Documentation moved to GitBook.

## 7.1.0

### Minor Changes

- Reintroduced translation support
- Introduce new music related commands: `fastforward`, `rewind`, `remove`
- Support sharding via environment variables

## 7.0.0

### Major Changes

- **This is a breaking change**
- Internal structure changed
- We no longer support ArangoDB as official database, the new official databases are SQLite and PostgreSQL
- Commands are no longer objects, instead they're based off classes
- Command indexing changed, commands can now be nested inside directories
- Event idexing changed, every event can now supply a directory to run multiple event handlers for one event
- Removed ffmpeg support for music streaming
- Removed Rancher scaling, this is replaced with Kubernetes scaling
- Removed Elasticsearch logging

## 6.2.1

### Patch Changes

- Security release with updated dependencies, including `js-yaml` and `lodash`. Updating is highly recommended. Fully compatible with previous 6.2.x releases.
- `settings` now ignores uppercase in setting names ([#355](https://github.com/TheSharks/WildBeast/issues/355)).
- Fixed the `info` command and a duplicated `setlevel` entry in command usage.
- Changed the invite URL.

## 6.2.0

_Reconstructed from git history because no release notes were published for this version._

### Minor Changes

- **Breaking for Rancher deployments:** autoscaling now targets Kubernetes StatefulSets instead of Rancher Cattle.
- Added the `jpeg` command.
- Merged `hackban` into `ban`.
- Renamed the translation string `PERMISSIONS_MALFORMED` to `COMMAND_SYNTAX_INVALID`.
- Stopped using `url.parse`, which Node.js 11 deprecates.
- Fixed welcome messages, shard error handling, skipping when using the ffmpeg encoder, and an error on voice disconnects ([#380](https://github.com/TheSharks/WildBeast/issues/380)).

## 6.1.1

### Patch Changes

- Stylistic changes
- Corrected documentation on decoupling to correctly expose both ports of Lavalink. Internal changes to reduce the quirks with this process
- Updated `docker-compose.yml` to allow updating of the WildBeast source code without decoupling
- Added `restPort` property to Lavalink node configuration
- Upgraded Lavalink to v3 and ArangoDB to 3.3.14

## 6.1.0

### Minor Changes

- Removed translation submodule, we now include the standard file by default. Translations are able to be downloaded from our crowdin project
- CircleCI will now automatically include translations into new Docker images
- For Docker images, uws is locked to v10.148.1
- Commands that call external APIs will now indicate errors
- Music command have been updated to support lavalink v3
- Added optional embedded database powered by LokiJS
- Added new ffmpeg based voice encoder
- `++meme` will no longer use imgflip, memegen is used instead
- `++settings` will error out if an unknown language is being set
- Encoders and drivers are loaded on-demand instead of requiring them all
- Elasticsearch logging will now log command arguments instead of the full message
- Version checking will check for git commits instead of versions only, this falls back to original version check if git is not available

## 6.0.0

### Major Changes

- **This is a breaking release, nothing is backwards compatible.**
- Entire internal structure changed.
- We no longer officially support RethinkDB as a database, the official database is ArangoDB.
- Command indexing changed, each command lives in its own file now.
- Changed Discord library from Discordie to Eris (rip)
- All event handlers live in separate files instead of all being defined in the main script.
- **BREAKING CHANGE**: All configuration is now declared in the environment, `.env` files are supported. env vars are explained below:

  | Variable | Required | Function |
  |----------|----------|----------|
  | `BOT_TOKEN` | **Mandatory** | The token to use |
  | `BOT_PREFIX` | **Mandatory** | The prefix to use |
  | `WILDBEAST_MASTERS` | **Mandatory** | String of user IDs separated by pipe characters that should be considered master users |
  | `WILDBEAST_LANGUAGE` | Optional | Set default language to use |
  | `WILDBEAST_SUPPRESS_COMMANDLOG` | Optional | If set, suppresses loglevel `CMD` |
  | `WILDBEAST_PREFERRED_DATABASE` | Optional | Override the database driver used, defaults to `arangodb` |
  | `WILDBEAST_PREFERRED_ENDCODER` | Optional | Override default encoder |
  | `WILDBEAST_VOICE_PERSIST` | Optional | Override default behaviour of leaving voice channels when playlists are done |
  | `WILDBEAST_DISABLE_MUSIC` | Optional | If set, prevent any encoder from being loaded |
  | `BEZERK_URI` | Optional | URI of Bezerk server |
  | `BEZERK_PASSWORD` | Optional | Password for Bezerk server |
  | `ELASTICSEARCH_URI` | Optional | If set, configure logging to log to Elasticsearch |
  | `ELASTICSEARCH_INDEX` | Optional | Override default index of `wildbeast` for Elasticsearch logging |
  | `SENTRY_DSN` | Optional | If set, configure error logging to report to Sentry as well |
  | `ARANGO_URI` | Optional | If set, override the default Arango URI of `http://localhost:8529` |
  | `ARANGO_USERNAME` | Required if running default | Set the username used for authenticating with Arango |
  | `ARANGO_PASSWORD` | Required if running default | Set the password used for authenticating with Arango |
  | `ARANGO_DATABASE` | Optional | If set, override the default database used, defaults to `wildbeast` |
  | `NODE_ENV` | Optional | If set to `debug`, enable verbose logging |
  | `IMGFLIP_USERNAME` | Optional | Set username to use with Imgflip |
  | `IMGFLIP_PASSWORD` | Optional | Set Imgflip password |
  | `IMGUR_KEY` | Optional | Set Imgur key |
  | `TWITCH_ID` | Optional | Set Twitch client ID |
  | `LAVA_NODES` | Required | JSON string containing Lavalink node information |
  | `RANCHER_AUTOSCALE` | Optional | If set, enable additional features exclusive to Rancher orchestrated environments |

## 5.0.0

### Major Changes

- Skipped, this was developed internally but never released or finished.

## 4.5.0

### Minor Changes

- Improvements to command handler.
- Improvement to permissions database controller.
- Improvement to customize database controller.
- Improvement to join-voice command.
- Improvement to songs playing.

## 4.4.0

### Minor Changes

- Improvements to help handler.
- Added aliases to `dogfact` and `catfact`.
- Changed API of `catfact` to a working version.
- Change urbandictionary format to embed style.

## 4.3.0

### Minor Changes

- Added Contributor Covenant Code of Conduct as per GitHub's new standards.
- Reworked Docker container: Changed the way the database creation works (Migrated from Dockerfile to entrypoint.sh).
- Dropped user account support and Mashape integration.
- The bot now uses the `dev` version of `discordie`.
- Removed `request` and `unirest` in favor of `superagent`.
- Added `hackban`, `softban`, `randomdog`, `dogfact`, `shorten` commands.
- Updated `kick` and `ban` commands to allow for reason submitting to audit logs.
- Miscellaneous bug fixes and internal changes.

## 4.2.2

### Patch Changes

- Improvements to errors and other debug information.
- Added 3 new role related commands: `addrole`, `takerole` and `colorrole`. Refer to http://docs.thesharks.xyz/commands for more information.
- Added dogfact command.
- Handle attempts to delete messages older than 2 weeks due to changes to the message delete API endpoint.
- And as per usual, miscellaneous bug fixes and issue resolves.

## 4.2.1

### Patch Changes

- Reworked sestatus command, particular improvements:
  - Allow for more status options to be passed. (Online, idle, DND, invisible)
  - Allow status to be cleared if no suffix is passed.
  - Misc improvements and added PEBKAC repellant.
- More verbose logging for the request command to improve capability to debug voice errors.
- Other miscellaneous fixes.

## 4.2.0

### Minor Changes

- Added Elasticsearch as an option to store logs to, file based logging is semi-deprecated because of this.
- Added [Bezerk](https://github.com/TheSharks/Bezerk) support.
- Added Imgur key, required for the new `randommeme` command.
- Added global ignoring.
- Added the ability to customize initial volume when joining voice.
- Playlist can be cleared with `++playlist clear`
- Specific songs can be removed from the playlist with `++playlist remove <number>`
- Tags from users can be listed with `++tag list @User`
- Random tags can be showed with `++tag random`
- Botapi variable for node-cleverbot has been set.

## 4.1.0

### Minor Changes

- Added Dockerfiles = Docker support. Documentation for Docker installation added.
- Added a npm script to create database tables, `npm run-script dbcreate`. Removes `--createdatabase` being required at intial run.
- Informational commands like `info` use Discord embeds now.
- Added xkcd comic search command back.
- Songs can now be deleted from the playlist. (`++playlist delete <position>`)
- Bugsnag is added as a dependency for reporting errors, **bugsnag is not required to run WildBeast.**
- Added rankup command which allows increase of user level by one.
- Database now tracks guild owner changes so level 4 permissions are transferred automatically.
- Remove obsolete features (CSE, chat logger etc.) that are remnants from pre-2.0 or similar.

## 4.0.0

### Major Changes

- **This update is a breaking change, back up your configs before updating!**
- Retired nedb for datastorage, now using RethinkDB. Setup process now requires setup of local RDB server, documentation updated to reflect.
- Tags now use TagScript which allows for a more flexible tag system.
- YouTubeDL now tries to get only audio to lower your bandwidth usage.
- Waiting music now shuffles between two songs.
- Tons of miscellaneous bug fixes.
- *When updating to this version, make sure you have read the updated documentation to get it running again.*

## 3.2.0

### Minor Changes

- Internal tweaks.
- Retired XL formatting in help for INI formatting.
- WildBeast now alerts the user with a more descriptive error message if the config file is invalid or missing.
- The special word `%user` now resolves to a mention instead of the username.
- `INVALID` doesn't get dumped to the playlist anymore if YouTube videos from a YT playlist fail to fetch, they'll get silently dropped instead.
- `leave` is renamed to `leave-server` to avoid confusion.

## 3.1.1

### Patch Changes

- Fixed welcome message not sending properly when set to private.

## 3.1.0

### Minor Changes

- Welcome messages can now be send via private messages.

## 3.0.0

### Major Changes

- Masters are now at `Infinity` instead of 9.
- Voice channel join messages now use a customized prefix if available.

## 3.0.0-beta.6

### Minor Changes

- Introduced `shuffle` and `voteskip` as music commands.
- Introduced `master` as a new access level.
- Several small tweaks and improvements.

## 3.0.0-beta.5

### Minor Changes

- Several improvements.

## 3.0.0-beta.4

### Minor Changes

- Added the ability to set roles to access levels.

## 3.0.0-beta.3

### Minor Changes

- Improved performance from YouTube playlist fetching.
- Added `shardmode`

## 3.0.0-beta.2

### Minor Changes

- Fixed initial setup misbehaving if user was sure about using a normal Discord account.
- Enabled versionchecker.
- Fixed `voice` not working properly if user was not connected to any voice channel.
- Fixed some internal quirks.

## 3.0.0-beta.1

### Minor Changes

- Introduced tags.

## 3.0.0-alpha.2

### Minor Changes

- Enabled command alias system.
- Changed giphy endpoint for more randomness.
- Added a `noDM` key.

## 3.0.0-alpha.1

### Minor Changes

- Initial release, featuring all-new code.

## 2.1.1

### Patch Changes

- Added timeouts.
- Changed `request` to only accept full links from now on.
- Made preparations for a future update.

## 2.1.0

### Minor Changes

- Changed callbacks to promises.
- Removed `playliststart`, playlists start automatically after the first video has been entered.
- Extended timeout for initial join.
- Several small tweaks.

## 2.0.0

### Major Changes

- Revamped database system.
- Added token login support for the upcoming official Discord API.
- Added expansive server-specific customization options.
- Added user tracking for namechanges.
- Added an upgrade script for users to upgrade from gamma.7 to 2.0.0
- Removed server defaulting system.
- Removed unneeded and unfinished files in `runtime`.
- Removed unnecessary fluff from `config.json`.
- Removed `welcoming-whitellist.json`, this is now handled by `customize`.
- Removed `birds`, `ìdle` and `online`, `idle` and `online` are replaced with `setstatus`.
- Temporary removed server blacklisting system, this will be reintroduced later.

## 2.0.0-gamma.7

### Minor Changes

- Changed welcoming system to adhere to a whitelist instead of being global.
- Added server blacklisting for `join-server`.
- **IMPORTANT** Changed `join-server` to use mentions instead of usernames, the new invocation is `join-server @WildBeast <instant-invite>`, change `WildBeast` with your bots username.

## 2.0.0-gamma.6

### Minor Changes

- Added YouTube playlist support.

## 2.0.0-gamma.5

### Minor Changes

- Removed `play` and `yt-play`.
- Added playlisting for YouTube video's.

## 2.0.0-gamma.4

### Minor Changes

- Revamped music streaming permissions due to the way the normal permissions handle.
- Added some extra commands.
- Hopefully improved the reliability of `stop` for music streaming.
- Made preparations for a future update.

## 2.0.0-gamma.3

### Minor Changes

- *This is a relative small update.*
- Added YouTube streaming.

## 2.0.0-gamma.2

### Minor Changes

- Added some extra commands.
- Revamped debug mode and verbose logging.
- Changed `setowner` to set server owner to level 4 instead of level 3.
- Changed commands that where at level 4 to level 5.

## 2.0.0-gamma.1

### Minor Changes

- Added a timeout feature.
- **GET HYPED FOR MUSIC STREAMING!**
- Changed `versionchecker.js` ability to check for beta versions to gamma version checking.
- Moved to LevelDB instead of Redis for handling permission storage and handling timeouts.

## 2.0.0-beta.5

### Minor Changes

- Fixes several problems caused by 2.0.0-beta.4
- Added an *incomplete* server defaulting system.
- Added `setstatus`.
- Changed the fixed length of `cmd_prefix` to a dynamic length.
- Changed the fixed character prefix to switch to mention activation if desired.

## 2.0.0-beta.4

### Minor Changes

- Fixed `myapifilms_token` not existing.
- Fixed problems with `++setowner`.
- Added `debug_mode` and `verbose_logging`. *(Note, only enable these on request of the devs!)*
- Added a config value that'll change the way `++help` functions.
- Updated the layout of `config.json`, **meaning that users need to remake their config files.**

## 2.0.0-beta.3

### Minor Changes

- Fixed `giphy.js` not having requires.
- Fixed `suffix` not behaving accordingly.
- Added `++fortunecow`, `++randomcat`, `++rule34` and `++leetspeak`.
- Added `mashape_key` to `config.json`.
- Removed NSFW flags from commands that did not need them, as this will cause problems with `++help`.
- Removed `deletion.js`, as this is needlessly split.

## 2.0.0-beta.2

### Minor Changes

- Updated `versionchecker.js` to check for beta updates.
- Moved to double prefix activation instead of single prefix activation as requested by Discord API, we recommend using `++`.
- Bot is also compliant with the [Discord bot best practises](https://github.com/meew0/discord-bot-best-practices), also requested by Discord API.

## 2.0.0-beta.1

### Minor Changes

- Initial release of DougBot 2.0, featuring new permission system and stability improvements.
