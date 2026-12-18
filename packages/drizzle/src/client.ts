import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema.js'

export type Database = NodePgDatabase<typeof schema>

/** Explicit connection ownership for application composition and isolated tests. */
export function createDatabase(
  connectionString: string,
  onIdleError?: (error: Error) => void,
) {
  if (!connectionString)
    throw new Error('Database connection string is required')
  const ownedPool = new Pool({ connectionString })
  // The pool emits 'error' when an idle connection drops, as on a Postgres
  // restart. It has already discarded that connection; without a listener
  // the event is an uncaught exception that ends the process.
  ownedPool.on('error', (error) => onIdleError?.(error))
  const db = drizzle(ownedPool, { schema })
  let closing: Promise<void> | undefined
  return {
    db,
    close: () => (closing ??= ownedPool.end()),
    /** Reserve a connection for session advisory locks and discard it on failure. */
    withSession: async <T>(
      work: (session: Database) => Promise<T>,
    ): Promise<T> => {
      const client = await ownedPool.connect()
      try {
        const result = await work(drizzle(client, { schema }))
        client.release()
        return result
      } catch (error) {
        client.release(true)
        throw error
      }
    },
  }
}
