import { createDatabase, reminders } from '@thesharks/drizzle'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PostgresReminders } from '../src/adapters/reminders-postgres.mjs'
import type { NewReminder } from '../src/reminders/service.mjs'

const url = process.env.DATABASE_URL
const at = (minutes: number) => new Date(Date.UTC(2027, 0, 1, 0, minutes))
const reminder = (userId: bigint, minutes: number): NewReminder => ({
  userId,
  channelId: null,
  content: `in ${minutes}`,
  language: 'en-US',
  dueAt: at(minutes),
})

describe.skipIf(!url)('reminders (PostgreSQL)', () => {
  let connection: ReturnType<typeof createDatabase>
  let repository: PostgresReminders

  beforeAll(() => {
    connection = createDatabase(url!)
    repository = new PostgresReminders(() => connection.db)
  })
  beforeEach(async () => {
    await connection.db.delete(reminders)
  })
  afterAll(() => connection.close())

  it('caps reminders per user', async () => {
    expect(await repository.create(reminder(1n, 10), 1)).toMatchObject({
      userId: 1n,
      content: 'in 10',
    })
    expect(await repository.create(reminder(1n, 20), 1)).toBeUndefined()
    expect(await repository.create(reminder(2n, 20), 1)).toBeDefined()
  })

  it('lists a user’s reminders soonest first', async () => {
    await repository.create(reminder(1n, 30), 10)
    await repository.create(reminder(1n, 10), 10)
    await repository.create(reminder(2n, 20), 10)
    expect((await repository.list(1n)).map((row) => row.content)).toEqual([
      'in 10',
      'in 30',
    ])
  })

  it('removes only the owner’s reminder', async () => {
    const created = await repository.create(reminder(1n, 10), 10)
    expect(await repository.remove(2n, created!.id)).toBeUndefined()
    expect(await repository.remove(1n, created!.id)).toMatchObject({
      id: created!.id,
    })
    expect(await repository.list(1n)).toEqual([])
  })

  it('returns what is due, oldest first, up to the batch size', async () => {
    await repository.create(reminder(1n, 20), 10)
    await repository.create(reminder(1n, 10), 10)
    await repository.create(reminder(1n, 40), 10)
    expect(
      (await repository.due(at(30), 10)).map((row) => row.content),
    ).toEqual(['in 10', 'in 20'])
    expect(await repository.due(at(30), 1)).toHaveLength(1)
  })
})
