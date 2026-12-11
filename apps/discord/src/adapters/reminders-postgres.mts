import {
  and,
  asc,
  count,
  type Database,
  eq,
  lte,
  reminders,
} from '@thesharks/drizzle'
import type {
  NewReminder,
  Reminder,
  ReminderRepository,
} from '../reminders/service.mjs'

export class PostgresReminders implements ReminderRepository {
  public constructor(private readonly database: () => Database) {}

  public async create(
    reminder: NewReminder,
    cap: number,
  ): Promise<Reminder | undefined> {
    // Two concurrent requests can both pass the count and leave the user one
    // over the cap. The cap guards storage, so that is acceptable.
    return this.database().transaction(async (tx) => {
      const [held] = await tx
        .select({ value: count() })
        .from(reminders)
        .where(eq(reminders.userId, reminder.userId))
      if ((held?.value ?? 0) >= cap) return undefined
      const [created] = await tx.insert(reminders).values(reminder).returning()
      return created
    })
  }

  public async list(userId: bigint): Promise<Reminder[]> {
    return this.database()
      .select()
      .from(reminders)
      .where(eq(reminders.userId, userId))
      .orderBy(asc(reminders.dueAt))
  }

  public async remove(
    userId: bigint,
    id: number,
  ): Promise<Reminder | undefined> {
    const [removed] = await this.database()
      .delete(reminders)
      .where(and(eq(reminders.id, id), eq(reminders.userId, userId)))
      .returning()
    return removed
  }

  public async due(now: Date, limit: number): Promise<Reminder[]> {
    return this.database()
      .select()
      .from(reminders)
      .where(lte(reminders.dueAt, now))
      .orderBy(asc(reminders.dueAt))
      .limit(limit)
  }

  public async delete(id: number): Promise<void> {
    await this.database().delete(reminders).where(eq(reminders.id, id))
  }
}
