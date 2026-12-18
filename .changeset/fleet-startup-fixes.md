---
"@thesharks/discord": patch
---

- Only shard 0's worker registers the application commands. Every worker used to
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
