import type { ILogger } from '@sapphire/framework'

/** No-op logger for pieces under test. */
export const silentLogger: ILogger = {
  has: () => false,
  trace: () => undefined,
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  fatal: () => undefined,
  write: () => undefined,
}
