#!/usr/bin/env bash
set -euo pipefail

echo "🚀 Setting up devcontainer..."

wait_for() {
  local label="$1"
  shift
  local attempts=30
  for ((i = 1; i <= attempts; i++)); do
    if "$@" > /dev/null 2>&1; then
      echo "✅ ${label} is ready"
      return 0
    fi
    echo "⏳ Waiting for ${label} (${i}/${attempts})..."
    sleep 2
  done
  echo "❌ ${label} did not become ready in time" >&2
  return 1
}

wait_for "PostgreSQL" pg_isready -h db -p 5432 -U postgres -d wildbeast
wait_for "Redis" redis-cli -h redis -p 6379 ping

# Install dependencies
echo "📦 Installing dependencies..."
pnpm install --frozen-lockfile

# Apply the Drizzle migrations so the dev database has the current schema.
# Idempotent: a migrated database is a no-op.
echo "🗄️ Applying database migrations..."
pnpm --filter @thesharks/drizzle migrate

if [ ! -f apps/discord/.env ]; then
  echo "ℹ️ Next step: copy apps/discord/.env.example to apps/discord/.env and set DISCORD_TOKEN."
fi
