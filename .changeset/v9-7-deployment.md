---
'@thesharks/discord': minor
---

Added deployment tooling for containers.

- `apps/discord/docker-compose.yml` runs the bot with PostgreSQL and Redis and applies database migrations before the bot starts.
- `WILDBEAST_DISCORD_API_URL` sends Discord REST requests through a rate limit proxy such as `discordjs/proxy`, so every shard worker shares one view of Discord's rate limits.
- `WILDBEAST_HEALTH_PORT` makes the cluster manager serve `/livez` and `/readyz` for container health checks. The image sets it to `8081`, and its `HEALTHCHECK` probes `/livez`.
- The published image is signed with cosign and carries an SBOM and full build provenance. [Verifying an image](https://wildbeast.guide/self-hosting/running-in-production/#verifying-an-image) has the commands that check them.
