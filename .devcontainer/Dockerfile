# The digest pins the exact base image; Dependabot moves it.
# Matches CI's Node 26 LTS and ships Debian Trixie's PostgreSQL 17 client.
FROM mcr.microsoft.com/devcontainers/javascript-node:26-trixie@sha256:294bebcbbc229249a8eb0867cf305e82aee9c307e95d46b02518c3335a663b51

# Install CLI tools for Redis and Postgres.
RUN apt-get update && export DEBIAN_FRONTEND=noninteractive \
  && apt-get -y install --no-install-recommends redis-tools postgresql-client \
  && rm -rf /var/lib/apt/lists/*
