---
'@thesharks/discord': minor
---

Added `WILDBEAST_DISCORD_API_URL`, which sends Discord REST requests through a rate limit proxy such as `discordjs/proxy` so every shard worker shares one view of Discord's rate limits.
