<div>
  <div style="margin-left:auto;margin-right:auto;">
    <p align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.svg">
        <img src="assets/logo-light.svg" alt="WildBeast" height="72">
      </picture>
    </p>
    <p align="center" style="margin:0;">
      <a href="https://github.com/TheSharks/WildBeast/releases"><img src="https://img.shields.io/github/package-json/v/TheSharks/WildBeast.svg?filename=apps%2Fdiscord%2Fpackage.json&label=version&style=for-the-badge&maxAge=300" alt="Version"></a>
      <a href="https://github.com/TheSharks/WildBeast/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/TheSharks/WildBeast/ci.yml?branch=master&label=CI&logo=githubactions&logoColor=white&style=for-the-badge&maxAge=300" alt="CI status"></a>
      <a href="https://scorecard.dev/viewer/?uri=github.com/TheSharks/WildBeast"><img src="https://img.shields.io/ossf-scorecard/github.com/TheSharks/WildBeast?label=scorecard&style=for-the-badge&maxAge=300" alt="OpenSSF Scorecard"></a>
      <a href="LICENSE.md"><img src="https://img.shields.io/badge/License-MPL--2.0-orange?style=for-the-badge&maxAge=300" alt="License: MPL-2.0 with addendums"></a>
    </p>
    <p align="center" style="margin:0;">
      <a href="https://github.com/TheSharks/WildBeast/pkgs/container/wildbeast"><img src="https://img.shields.io/badge/Image-ghcr.io-blue?logo=docker&style=for-the-badge&maxAge=300" alt="Container image on GHCR"></a>
      <a title="Crowdin" target="_blank" href="https://crowdin.com/project/wildbeast"><img src="https://img.shields.io/badge/Localization-Crowdin-blue?logo=crowdin&style=for-the-badge&maxAge=300" alt="Localization on Crowdin"></a>
      <a href="https://discord.gg/wildbot"><img src="https://img.shields.io/discord/110462143152803840.svg?logo=discord&style=for-the-badge&maxAge=300" alt="Discord server"></a>
      <a href="https://github.com/sponsors/Dougley"><img src="https://img.shields.io/github/sponsors/Dougley.svg?logo=githubsponsors&style=for-the-badge&maxAge=300" alt="GitHub Sponsors"></a>
    </p>
  </div>
</div>

---

WildBeast is a Discord bot built on Sapphire and discord.js with slash commands, TagScript tags, autonomous sharding, and OpenTelemetry instrumentation.  
This is also the open source framework for [WildBot on Discord](https://invite.thesharks.xyz).

## Main features

- Commands, listeners, interaction handlers, and scheduled tasks are Sapphire pieces loaded and reloaded independently.
- Shards run in worker threads and rebalance across processes using Redis leases in autonomous mode.
- OpenTelemetry instrumentation exports traces, metrics, and logs over OTLP when an endpoint is configured.

Visit our [documentation](https://wildbeast.guide/) for more information.

### Hosted instance

A public instance, WildBot, is available at https://invite.thesharks.xyz.

### Self-hosting

Follow the [getting started guide](https://wildbeast.guide/self-hosting/getting-started/) to run your own instance.

## Repository layout

This is a pnpm workspace managed with [Turborepo](https://turborepo.dev/):

| Path                  | Description                                          |
| --------------------- | ---------------------------------------------------- |
| `apps/discord`        | The Discord bot, built on [Sapphire](https://sapphirejs.dev/) and [discord.js](https://discord.js.org/) |
| `apps/docs`           | The documentation site, built with [Starlight](https://starlight.astro.build/) |
| `packages/analytics`  | OpenTelemetry-based analytics                        |
| `packages/drizzle`    | Database client and schema ([Drizzle ORM](https://orm.drizzle.team/)) |
| `packages/tagscript`  | TagScript interpreter                                |
| `packages/test-utils` | Shared test helpers                                  |
| `packages/tsconfig`   | Shared TypeScript configuration                      |
| `packages/tui`        | Terminal dashboard for metrics and logs              |

## Development

Requirements: Node.js 26 or later and [pnpm](https://pnpm.io/). The [devcontainer](.devcontainer) starts PostgreSQL 17, Redis 7, and an OpenTelemetry collector.

```bash
pnpm install   # install dependencies
pnpm dev       # start everything in watch mode
pnpm build     # build all workspaces
pnpm test      # run tests
pnpm lint      # check style and lint rules (Biome)
```

See [CONTRIBUTING.md](.github/CONTRIBUTING.md) for contribution guidelines.

---

"Discord", "Discord App", and any associated logos are registered trademarks of Discord, inc.
