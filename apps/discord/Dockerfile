# The digest pins the exact base image; Dependabot moves it.
FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS build

# Node 25 and later images don't include Corepack. It installs the pnpm
# version that package.json names in packageManager.
RUN npm install --global corepack@0.37.0 && corepack enable
WORKDIR /workspace

# The Discord app consumes local workspace packages, so installation and
# compilation must run from the monorepo root. Build with:
#   docker build -f apps/discord/Dockerfile .
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json ./
COPY apps/discord ./apps/discord
COPY packages ./packages

RUN pnpm install --frozen-lockfile
RUN pnpm --filter @thesharks/discord... build
# postbuild copies src/languages and src/emojis/icons into dist; fail the
# build if a copy did not happen so the image never ships without
# translations or icons.
RUN test -d apps/discord/dist/languages || (echo 'dist/languages missing after build' && exit 1)
RUN test -d apps/discord/dist/emojis/icons || (echo 'dist/emojis/icons missing after build' && exit 1)
RUN pnpm --filter @thesharks/discord deploy --prod --legacy /prod/discord
RUN test -d /prod/discord/dist/languages || (echo 'dist/languages missing after deploy' && exit 1)
RUN test -d /prod/discord/dist/emojis/icons || (echo 'dist/emojis/icons missing after deploy' && exit 1)

FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS runtime

ARG COMMIT
# Set by CI so Sentry events map to the release created at publish time;
# telemetry falls back to GIT_COMMIT for manual builds that omit it.
ARG SENTRY_RELEASE
ENV GIT_COMMIT=$COMMIT \
    NODE_ENV=production \
    SENTRY_RELEASE=$SENTRY_RELEASE
WORKDIR /usr/wildbeast

COPY --from=build --chown=node:node /prod/discord ./

# The cluster manager serves /livez and /readyz on this port.
ENV WILDBEAST_HEALTH_PORT=8081
# Liveness only: Swarm and autoheal restart an unhealthy container, and a
# restart during a Discord outage spends gateway identifies. An empty
# WILDBEAST_HEALTH_PORT turns the server off, and the check then passes.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD [ -z "$WILDBEAST_HEALTH_PORT" ] || wget -q -O /dev/null "http://127.0.0.1:$WILDBEAST_HEALTH_PORT/livez"
USER node

CMD ["node", "dist/cluster.mjs"]
