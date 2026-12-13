import { Queue } from 'bullmq'
import { ObjectId } from 'mongodb'
import { CRON_TIME_ZONE, spreadWithinMinute } from '@/lib/cron'
import { closeThreadQueue } from './thread-queue'
import { agentTriggers, liveTriggerShapeFilter } from './trigger-db'
import { AGENT_TRIGGER_QUEUE, buildBullMQConnection } from './trigger-scheduler-setup'
import { sweepExpiredTriggers } from './trigger-service/expiry'

export { buildBullMQConnection } from './trigger-scheduler-setup'

export const expireTriggers = (now = new Date()) => sweepExpiredTriggers(now, unscheduleCronTrigger)

let _queue: Queue | undefined

export function openTriggerQueue(connection: ReturnType<typeof buildBullMQConnection>) {
  _queue = new Queue(AGENT_TRIGGER_QUEUE, { connection })

  return _queue
}

export async function closeTriggerQueues(): Promise<void> {
  await closeThreadQueue()
  await _queue?.close()
  _queue = undefined
}

async function _upsertJobScheduler(
  triggerId: string,
  cronExpression: string,
  timeZone = CRON_TIME_ZONE,
): Promise<void> {
  await _queue!.upsertJobScheduler(
    `trigger:${triggerId}`,
    // Within the scheduled minute: hourly Triggers otherwise all start at :00:00 together.
    { pattern: spreadWithinMinute(triggerId, cronExpression), tz: timeZone },
    {
      name: 'run-trigger',
      data: { triggerId },
      opts: { attempts: 1, removeOnComplete: 100, removeOnFail: 50 },
    },
  )
}

/** Drops cron schedules whose trigger row is gone or no longer an enabled cron. */
export async function removeOrphanJobSchedulers(): Promise<number> {
  let removed = 0

  for (const { key } of await _queue!.getJobSchedulers()) {
    const triggerId = key.startsWith('trigger:') ? key.slice('trigger:'.length) : undefined

    if (!triggerId || !ObjectId.isValid(triggerId)) continue
    const live = await agentTriggers().countDocuments({
      ...liveTriggerShapeFilter,
      _id: new ObjectId(triggerId),
      triggerType: 'cron',
      enabled: true,
    })

    if (live > 0) continue
    await _queue!.removeJobScheduler(key)
    removed += 1
  }

  return removed
}

export async function scheduleOneTime(trigger: import('./trigger-db').AgentTrigger) {
  if (!_queue || !trigger.onceAt || !trigger._id) throw new Error('The scheduler is unavailable.')
  const triggerId = trigger._id.toHexString(),
    onceAt = trigger.onceAt.getTime(),
    revision = trigger.configRevision

  await _queue.add(
    'run-trigger',
    { triggerId, onceAt, revision },
    {
      jobId: 'once-' + triggerId + '-' + String(revision),
      delay: Math.max(0, onceAt - Date.now()),
      attempts: 1,
      removeOnComplete: 100,
      removeOnFail: 50,
    },
  )
}

export async function scheduleUsageReset(occurrenceId: string, at: Date) {
  if (!_queue) throw new Error('The scheduler is unavailable.')
  await _queue.add(
    'project-usage-reset',
    { occurrenceId },
    {
      jobId: 'usage-' + occurrenceId,
      delay: Math.max(0, at.getTime() - Date.now()) + 1000,
      attempts: 1,
      removeOnComplete: 100,
      removeOnFail: 50,
    },
  )
}

export async function scheduleCronTrigger(
  triggerId: string,
  cronExpression: string,
  timeZone?: string,
): Promise<void> {
  if (!_queue) return
  await _upsertJobScheduler(triggerId, cronExpression, timeZone)
}

export async function unscheduleCronTrigger(triggerId: string): Promise<void> {
  if (!_queue) return
  await _queue.removeJobScheduler(`trigger:${triggerId}`)
}
