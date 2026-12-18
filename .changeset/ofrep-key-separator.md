---
"@thesharks/discord": patch
---

Added `WILDBEAST_OFREP_KEY_SEPARATOR` for flag services whose keys can't contain
dots. With `-`, which Flipt needs, the bot requests `features-commands-ping` for
`features.commands.ping`. Metrics and Sentry keep the dotted key.
