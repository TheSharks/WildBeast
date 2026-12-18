import type { ScheduledTask } from '@sapphire/plugin-scheduled-tasks'
import { AppScheduledTask } from '../structures/task.mjs'
import { meter } from '../telemetry/meter.mjs'

const deliveryCounter = meter.createCounter('discord_reminders_total', {
  description: 'Reminders handled by the delivery task, by result',
})

/**
 * Sends the reminders that are due. Reminders live in the database, not in
 * the queue, so they survive a change of shard total. Delivery is over REST
 * and app-global, so shard 0's worker runs it.
 */
export class ReminderDeliveryTask extends AppScheduledTask {
  public constructor(
    context: ScheduledTask.LoaderContext,
    options: ScheduledTask.Options,
  ) {
    super(context, { ...options, interval: 15_000, requiresShard: 0 })
  }

  protected override async execute() {
    const app = this.container.app
    const result = await app.reminders.deliverDue(
      app.reminderSender,
      app.work.signal,
      (reminder, error) =>
        this.container.logger.warn(
          `Could not send reminder ${reminder.id}; it is retried for a day after it was due`,
          error,
        ),
    )
    for (const [outcome, count] of Object.entries(result))
      if (count > 0) deliveryCounter.add(count, { result: outcome })
  }
}

declare module '@sapphire/plugin-scheduled-tasks' {
  interface ScheduledTasks {
    reminderDelivery: never
  }
}
