import { createRequire } from 'node:module'

const { version } = createRequire(import.meta.url)('../package.json') as {
  version: string
}

/**
 * The Sentry release every event carries. Official images set
 * `SENTRY_RELEASE` at build time. Anything else reports the name
 * `docker-publish.yml` gives the tagged release of this version, so events
 * from a source checkout or a manual build still land on that release.
 *
 * Imports nothing from the app: both entry points load it before telemetry
 * starts, and a module loaded that early must not create metric instruments.
 */
export const sentryRelease =
  process.env.SENTRY_RELEASE || `wildbeast@${version}`
