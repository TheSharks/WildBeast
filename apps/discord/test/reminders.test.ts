import { describe, expect, it, vi } from 'vitest'
import {
  type NewReminder,
  type Reminder,
  type ReminderRepository,
  ReminderService,
} from '../src/reminders/service.mjs'

const NOW = Date.UTC(2027, 0, 1)
const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const actor = { userId: 1n, grants: [] }

class Reminders implements ReminderRepository {
  public rows: Reminder[] = []
  private nextId = 1

  public async create(reminder: NewReminder, cap: number) {
    if (this.rows.filter((row) => row.userId === reminder.userId).length >= cap)
      return undefined
    const row = { ...reminder, id: this.nextId++, createdAt: new Date(NOW) }
    this.rows.push(row)
    return row
  }
  public async list(userId: bigint) {
    return this.rows.filter((row) => row.userId === userId)
  }
  public async remove(userId: bigint, id: number) {
    const row = this.rows.find(
      (candidate) => candidate.id === id && candidate.userId === userId,
    )
    if (row) await this.delete(id)
    return row
  }
  public async due(now: Date) {
    return this.rows.filter((row) => row.dueAt <= now)
  }
  public async delete(id: number) {
    this.rows = this.rows.filter((row) => row.id !== id)
  }
}

function setup(limit = 10) {
  const repository = new Reminders()
  let now = NOW
  const service = new ReminderService(
    repository,
    async () => limit,
    () => now,
  )
  const request = (delayMs: number) => ({
    content: 'water the plants',
    delayMs,
    channelId: 5n,
    language: 'en-US',
  })
  return {
    repository,
    service,
    request,
    advance: (ms: number) => {
      now += ms
    },
  }
}

describe('reminders', () => {
  it.each([
    ['sooner than a minute', 30_000],
    ['later than a year', 366 * DAY],
  ])('refuses a reminder %s', async (_case, delayMs) => {
    const { service, repository, request } = setup()
    expect(await service.create(actor, request(delayMs))).toEqual({
      kind: 'outOfRange',
    })
    expect(repository.rows).toEqual([])
  })

  it('stores a reminder until the user reaches their limit', async () => {
    const { service, request } = setup(1)
    expect(await service.create(actor, request(10 * MINUTE))).toMatchObject({
      kind: 'created',
      reminder: { dueAt: new Date(NOW + 10 * MINUTE), userId: 1n },
    })
    expect(await service.create(actor, request(10 * MINUTE))).toEqual({
      kind: 'limit',
      limit: 1,
    })
  })

  it('sends only what is due and removes what it sent', async () => {
    const { service, repository, request, advance } = setup()
    await service.create(actor, request(10 * MINUTE))
    await service.create(actor, request(60 * MINUTE))
    advance(15 * MINUTE)
    const send = vi.fn(async () => 'delivered' as const)

    expect(await service.deliverDue({ send })).toEqual({
      delivered: 1,
      dropped: 0,
      failed: 0,
    })
    expect(send).toHaveBeenCalledTimes(1)
    expect(repository.rows.map((row) => row.dueAt)).toEqual([
      new Date(NOW + 60 * MINUTE),
    ])
  })

  it('keeps a reminder that failed to send, then gives up after a day', async () => {
    const { service, repository, request, advance } = setup()
    await service.create(actor, request(10 * MINUTE))
    const send = vi.fn(async () => {
      throw new Error('Discord is down')
    })

    advance(15 * MINUTE)
    expect(await service.deliverDue({ send })).toMatchObject({ failed: 1 })
    expect(repository.rows).toHaveLength(1)

    advance(DAY)
    expect(await service.deliverDue({ send })).toMatchObject({ dropped: 1 })
    expect(repository.rows).toEqual([])
  })

  it('drops a reminder nobody can receive', async () => {
    const { service, repository, request, advance } = setup()
    await service.create(actor, request(10 * MINUTE))
    advance(15 * MINUTE)
    expect(
      await service.deliverDue({ send: async () => 'undeliverable' }),
    ).toMatchObject({ dropped: 1 })
    expect(repository.rows).toEqual([])
  })
})
