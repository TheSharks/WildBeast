---
title: Upgrading from v8
description: What changed between WildBeast v8 and v9, and how to move an existing installation.
sidebar:
  order: 3
---

Version 9 is a ground-up rewrite of WildBeast in TypeScript on
[Sapphire](https://www.sapphirejs.dev/) and discord.js, organized as a pnpm
and Turborepo monorepo. It is not a drop-in upgrade. Treat it as a fresh
installation that reuses only the supported v8 configuration listed below.

## New requirements

v9 needs more from its environment than v8 did:

- Node.js 24 or later (release 25 isn't supported) and pnpm.
- PostgreSQL, as in v8. v9 validates `DATABASE_URL` at boot and exits when
  the v9 migrations haven't been applied. The database backs tags,
  reminders, and the premium entitlement mirror.
- Redis, even for a single cluster. It backs the scheduled task queue and
  identify rate limiting.

[Getting started](/self-hosting/getting-started/) walks through a fresh
setup.

## Container images

The first v9 release moves the `latest` tag of
`ghcr.io/thesharks/wildbeast` from v8 to v9. A v8 deployment that pulls
`latest` then gets an image that exits at boot, because Redis and the v9
schema are missing. Pin v8 before that happens:

```bash
docker pull ghcr.io/thesharks/wildbeast:v8.1.0
```

v8 tags start with `v` (`v8`, `v8.1`, `v8.1.0`). v9 tags don't (`9`, `9.0`,
`9.0.0`). v9 images are built for `linux/amd64` and `linux/arm64`; the
`linux/arm/v7` build that v8 had is gone. v9 images are published to GitHub
Container Registry only, so the Docker Hub image stays at v8.

## Environment variables

`BOT_TOKEN` still works. v9 accepts it as a legacy alias for `DISCORD_TOKEN`,
so you can reuse your token setting. You must still configure the other v9
requirements. We recommend renaming it, since the rest of the documentation
refers to `DISCORD_TOKEN`.

WildBeast v9 no longer posts guild counts to third-party bot-listing
sites, and it ignores the v8 `TOP_GG_TOKEN`, `BOTS_GG_TOKEN`,
`DBL_COM_TOKEN`, `ONDISCORD_XYZ_TOKEN`, and `DEL_XYZ_TOKEN` settings. Remove
them, or run a separate listing-statistics publisher if those listings still
need periodic updates.

`DATABASE_URL`, `SENTRY_DSN`, `WILDBEAST_INVITE_OVERRIDE`, and the
`WILDBEAST_SHARDING_*` variables keep their v8 meaning. v9 ignores
`IMGUR_KEY`, `WILDBEAST_LANGUAGE`, and the `ELASTIC_*` variables: replies
follow each user's Discord language.

The [configuration reference](/self-hosting/configuration/) documents the
full set, including the Redis, clustering, premium, and telemetry variables
that had no v8 equivalent.

## Data

v9 uses the same database as v8 without touching v8's tables. The v9
migrations create their own tables (`"Tag"`, `"Guild"`, and others) next to
v8's `tags` table, so applying them to a v8 database is safe and the old
tags stay where they are. See [Database](/development/database/) for the
schema and how migrations are applied.

v8 tags were already stored per server, and v9 keeps that. After applying
the v9 migrations, copy them over with one statement:

```sql
INSERT INTO "Tag" ("guildId", "name", "content", "authorId")
SELECT guild, name, content, owner
FROM tags
WHERE char_length(name) <= 32
ORDER BY created_at, name
ON CONFLICT ("guildId", "name") DO NOTHING;
```

The statement skips two kinds of tag:

- Names longer than 32 characters, the v9 limit.
- Names that differ only by letter case within one server. v9 tag names are
  case-insensitive, so `Hello` and `hello` are one name and the first one
  copied is kept.

To list what was skipped:

```sql
SELECT guild, name FROM tags t
WHERE NOT EXISTS (
  SELECT 1 FROM "Tag" n
  WHERE n."guildId" = t.guild AND n.name = t.name AND n.content = t.content
);
```

The use count and the created and updated times of a v8 tag aren't copied,
because v9 doesn't store them. A copied tag longer than 2,000 characters
can't be shown, because that is Discord's message limit; shorten it with
`/tag edit`. v8 tag syntax that TagScript doesn't know renders as written.

## Commands

v9 uses Discord slash commands only, and the v8 prefix commands are gone.
The ported set is smaller than v8's and grows with each release. The
[command reference](/using/commands/) lists what's available today.

The full v8 prefix-command set isn't ported yet. That includes music,
moderation, and other utility commands outside the slash reference.
If a command you rely on isn't in the reference, it doesn't exist in v9
yet. Check the [GitHub issues](https://github.com/TheSharks/WildBeast/issues)
for an existing request before opening one.
