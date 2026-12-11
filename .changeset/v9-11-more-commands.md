---
'@thesharks/discord': minor
---

Added `/userinfo`, `/avatar`, `/serverinfo`, `/roleinfo`, `/remind`, `/coinflip`, `/choose`, `/rps`, `/trivia`, `/weather`, `/wikipedia`, `/define`, `/xkcd`, `/anime`, `/pokemon`, `/timestamp`, `/color`, and `/calc`, and a **Save as tag** message command. Commands now register for DMs, group DMs, and user installs when the application has User Install enabled. `/tag` and `/serverinfo` stay limited to servers the bot is in. Gated `/booru` sites now work in a DM with the bot. Apply migration `0013_reminders` before starting this version.

`/booru e621` works again: its requests name the project and an e621 account in the User-Agent, as e621's API rules ask, and read the response format e621 serves now. Its tag suggestions start at three characters, the shortest search e621 accepts. Lookup commands make their requests with `node:https` in place of `fetch`, which Cloudflare challenged on e621.
