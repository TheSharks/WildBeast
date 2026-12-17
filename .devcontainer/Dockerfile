# The digest pins the exact base image; Dependabot moves it.
# Matches CI's Node 24 LTS and ships Debian Trixie's PostgreSQL 17 client.
FROM mcr.microsoft.com/devcontainers/javascript-node:24-trixie@sha256:56a7d5570b644ed88c4ab3529f46bd662d656ebe9e73de06076af91a75fa8f3e

# Install CLI tools for Redis and Postgres.
RUN apt-get update && export DEBIAN_FRONTEND=noninteractive \
  && apt-get -y install --no-install-recommends redis-tools postgresql-client \
  && rm -rf /var/lib/apt/lists/*
