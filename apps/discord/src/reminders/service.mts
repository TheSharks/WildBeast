import type { Grant } from '../premium/model.mjs'

export interface Reminder {
  id: number
  userId: bigint
  /** Where it was set, when the bot can post there; the fallback for a closed DM. */
  channelId: bigint | null
  content: string
  language: string
  createdAt: Date
  dueAt: Date
}

export type NewReminder = Omit<Reminder, 'id' | 'createdAt'>

export interface ReminderRepository {
  /** Stores the reminder unless the user already holds `cap` of them. */
  create(reminder: NewReminder, cap: number): Promise<Reminder | undefined>
  /** A user's reminders, soonest first. */
  list(userId: bigint): Promise<Reminder[]>
  /** Removes one of the user's own reminders and returns it. */
  remove(userId: bigint, id: number): Promise<Reminder | undefined>
  /** Reminders due at `now`, oldest first. */
  due(now: Date, limit: number): Promise<Reminder[]>
  delete(id: number): Promise<void>
}

export interface ReminderSender {
  /**
   * `undeliverable` means no retry can succeed, for example a closed DM with
   * no channel to fall back to. Throw for anything that may pass.
   */
  send(reminder: Reminder): Promise<'delivered' | 'undeliverable'>
}

export interface ReminderActor {
  userId: bigint
  grants: readonly Grant[]
}

export interface ReminderRequest {
  content: string
  delayMs: number
  channelId: bigint | null
  language: string
}

export const REMINDER_MIN_DELAY_MS = 60_000
export const REMINDER_MAX_DELAY_MS = 365 * 24 * 60 * 60 * 1_000
/** A reminder that still cannot be sent this long after it was due is dropped. */
const GIVE_UP_AFTER_MS = 24 * 60 * 60 * 1_000
const DELIVERY_BATCH = 50

export interface DeliveryResult {
  delivered: number
  /** Removed without reaching the user. */
  dropped: number
  /** Left for the next run. */
  failed: number
}

export class ReminderService {
  public constructor(
    private readonly repository: ReminderRepository,
    private readonly limitFor: (actor: ReminderActor) => Promise<number>,
    private readonly now: () => number = Date.now,
  ) {}

  public async create(actor: ReminderActor, request: ReminderRequest) {
    if (
      request.delayMs < REMINDER_MIN_DELAY_MS ||
      request.delayMs > REMINDER_MAX_DELAY_MS
    )
      return { kind: 'outOfRange' as const }
    const limit = await this.limitFor(actor)
    const reminder = await this.repository.create(
      {
        userId: actor.userId,
        channelId: request.channelId,
        content: request.content,
        language: request.language,
        dueAt: new Date(this.now() + request.delayMs),
      },
      limit,
    )
    return reminder
      ? { kind: 'created' as const, reminder }
      : { kind: 'limit' as const, limit }
  }

  public list(userId: bigint): Promise<Reminder[]> {
    return this.repository.list(userId)
  }

  public cancel(userId: bigint, id: number): Promise<Reminder | undefined> {
    return this.repository.remove(userId, id)
  }

  /**
   * Send every reminder that is due. A reminder is deleted only after it was
   * sent, so a crash in between repeats it instead of losing it.
   */
  public async deliverDue(
    sender: ReminderSender,
    signal?: AbortSignal,
    onFailure?: (reminder: Reminder, error: unknown) => void,
  ): Promise<DeliveryResult> {
    const now = this.now()
    const result: DeliveryResult = { delivered: 0, dropped: 0, failed: 0 }
    for (const reminder of await this.repository.due(
      new Date(now),
      DELIVERY_BATCH,
    )) {
      if (signal?.aborted) break
      let outcome: 'delivered' | 'undeliverable'
      try {
        outcome = await sender.send(reminder)
      } catch (error) {
        onFailure?.(reminder, error)
        if (now - reminder.dueAt.getTime() < GIVE_UP_AFTER_MS) {
          result.failed += 1
          continue
        }
        outcome = 'undeliverable'
      }
      await this.repository.delete(reminder.id)
      if (outcome === 'delivered') result.delivered += 1
      else result.dropped += 1
    }
    return result
  }
}
