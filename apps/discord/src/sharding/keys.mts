import { hash } from 'node:crypto'

// Redis key prefixes. This module stays free of other app imports: the
// configuration needs it before telemetry starts, and a module loaded that
// early must not create metric instruments.

// Per-bot lock namespace (hashed token, never raw — PII).
export function identifyKeyPrefix(token: string): string {
  return `wildbeast:${hash('sha256', token).slice(0, 12)}:identify`
}
