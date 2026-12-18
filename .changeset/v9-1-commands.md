---
'@thesharks/discord': minor
---

Ported the v8 fun and utility commands: `/8ball`, `/advice`, `/booru`, `/cat`, `/dice`, `/dog`, `/info`, `/inspire`, `/invite`, `/ping`, and `/urbandictionary`.

Added `/userinfo`, `/avatar`, `/serverinfo`, `/roleinfo`, `/remind`, `/coinflip`, `/choose`, `/rps`, `/trivia`, `/weather`, `/wikipedia`, `/define`, `/xkcd`, `/anime`, `/pokemon`, `/timestamp`, `/color`, and `/calc`, and a **Save as tag** message command.

- Commands register for DMs, group DMs, and user installs when the application has User Install enabled. `/tag` and `/serverinfo` stay limited to servers the bot is in.
- `/booru` searches e926, the safe-rated mirror of e621, and nothing else. The e621, Rule34, and Derpibooru searches from v8 are gone: the bot no longer returns adult content anywhere.
- Command names, descriptions, and replies are localized. Translation strings are ICU messages, so plurals follow each language's rules.
- Replies are cards with one layout, and their buttons and rows use grey icons drawn from Tabler Icons. The bot uploads the icons to the application as emojis at boot and shows Unicode emojis until they exist. Set `features.tasks.emojiSync` to `false` to stop the uploads.
- `/remind` stores reminders in PostgreSQL. Apply migration `0013_reminders` before starting this version.
