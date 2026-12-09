import { createHash } from 'node:crypto'

// Redis key prefixes. This module stays free of other app imports: the
// configuration needs it before telemetry starts, and a module loaded that
// early must not create metric instruments.

// Per-bot lock namespace (hashed token, never raw — PII).
export function identifyKeyPrefix(token: string): string {
  const hash = createHash('sha256').update(token).digest('hex').slice(0, 12)
  return `wildbeast:${hash}:identify`
}
