---
'@thesharks/discord': major
---

WildBeast 9 is a ground-up rewrite in TypeScript on [Sapphire](https://www.sapphirejs.dev/) and discord.js, replacing `detritus-client`. It isn't a drop-in upgrade. Treat it as a fresh installation and follow [Upgrading from v8](https://wildbeast.guide/self-hosting/upgrading-from-v8/).

- Node.js 26 or later and pnpm are required.
- Redis is now required, even for a single cluster. It backs scheduled tasks and identify rate limiting. PostgreSQL is still required.
- `DISCORD_TOKEN` replaces `BOT_TOKEN`, which still works as a legacy alias. Most other settings are new. See the [configuration reference](https://wildbeast.guide/self-hosting/configuration/).
- Tags stay per server, but v8 tags aren't copied automatically. [Upgrading from v8](https://wildbeast.guide/self-hosting/upgrading-from-v8/#data) has the statement that copies them.
- Guild counts are no longer posted to bot-listing sites. The v8 listing tokens (`TOP_GG_TOKEN`, `BOTS_GG_TOKEN`, and the others) are ignored.
- Not carried over from v8: `/meme`, the Gelbooru source for `/booru`, and the avatar context menu action.
