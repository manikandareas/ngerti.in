import { ObjectId } from 'mongodb'
import { agentTriggers } from '../trigger-db'
import { occurrences } from './routine-binding'
import { record } from './routine-occurrence'

export async function resumeUsageOccurrence(id: string) {
  const occ = await occurrences().findOne({ _id: id, state: 'waiting' })

  if (!occ) return
  const trigger = await agentTriggers().findOne({
    _id: new ObjectId(occ.triggerId),
    enabled: true,
    configRevision: occ.revision,
    userId: occ.userId,
    teamId: occ.teamId,
  })

  if (!trigger || occ.stamp.kind !== 'scheduled') {
    await record(occ, { state: 'blocked', reason: 'Schedule changed.' }, ['waiting'])

    return
  }
  const { fireTrigger } = await import('../trigger-executor')
  const { run } = await fireTrigger(trigger, undefined, {
    runKind: 'scheduled',
    fireId: occ.stamp.fireId,
    retryId: id,
  })

  await run
}
