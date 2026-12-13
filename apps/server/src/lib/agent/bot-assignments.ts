import { createHash } from 'node:crypto'
import { workOrigin } from './work-links'
import { ownedBot, requireChief } from './bot-management'
import { assignmentTaskId } from './project-assignment-task'
import type { AssignmentWorkspace } from './projects/delegation-workspace'
import { listPendingUserMessages, takePendingUserMessages } from './pending-queue'
import type { ThreadActor } from './thread-bridge'

import { botAssignments, view, messageId } from './bot-assignment-store'
import type { BotAssignment } from './bot-assignment-store'
import { dispatch } from './bot-assignment-dispatch'

export async function assignBotTask(
  actor: ThreadActor,
  input: {
    workerBotId: string
    requestId: string
    instruction: string
    completionCriteria: string[]
    workspace?: AssignmentWorkspace
  },
) {
  const chief = await requireChief(actor)
  const worker = await ownedBot(actor, input.workerBotId)

  if (actor.sessionId === input.workerBotId) throw new Error('Choose another Bot.')
  const { runChannels } = await import('./run-admission')
  const { verifiedTurn } = await import('./verified-turn')
  const turn = await verifiedTurn(
    { ownerId: actor.userId, sessionId: actor.sessionId, teamId: actor.teamId },
    actor.streamId,
    actor.userId,
    actor.turnKey,
  )

  if (!actor.streamId || turn?.kind !== 'ordinary')
    throw new Error('An assignment requires a verified owner request.')
  const channels = await runChannels({
    userId: actor.userId,
    sessionId: actor.sessionId,
    streamId: actor.streamId,
  })
  const origin = input.workspace ? await workOrigin(actor, chief) : undefined

  if (origin)
    channels.splice(
      0,
      channels.length,
      ...(origin.originId === actor.sessionId ? [] : [origin.originId]),
    )
  const { briefingAssignment } = await import('./proactive-replies')
  const reply = await briefingAssignment(actor, input.workerBotId, channels, input.requestId)
  const _id = createHash('sha256')
    .update(
      JSON.stringify([
        actor.userId,
        actor.teamId,
        actor.sessionId,
        reply?.requestId ?? input.requestId,
      ]),
    )
    .digest('hex')
  const workspace =
    input.workspace ?? (chief.workspace?.projectId ? { mode: 'inherit' as const } : undefined)
  const now = new Date()
  const record: BotAssignment = {
    _id,
    userId: actor.userId,
    teamId: actor.teamId,
    coordinatorBotId: actor.sessionId,
    ...input,
    ...reply,
    ...(workspace ? { workspace, taskSessionId: assignmentTaskId(_id) } : {}),
    ...(channels.length ? { originChannelIds: channels.slice(0, 4) } : {}),
    status: 'queued',
    createdAt: now,
    updatedAt: now,
  }
  const inserted = await botAssignments().updateOne(
    { _id },
    { $setOnInsert: record },
    { upsert: true },
  )
  const saved = await botAssignments().findOne({ _id })

  if (
    !saved ||
    saved.workerBotId !== input.workerBotId ||
    saved.instruction !== input.instruction ||
    JSON.stringify(saved.workspace ?? null) !== JSON.stringify(workspace ?? null) ||
    JSON.stringify(saved.completionCriteria) !== JSON.stringify(input.completionCriteria)
  )
    throw new Error('This requestId identifies different work.')
  if (saved.status === 'blocked' && saved.dispatchError && !saved.dispatchedAt) {
    await botAssignments().updateOne(
      { _id, status: 'blocked', dispatchedAt: { $exists: false } },
      { $set: { status: 'queued', updatedAt: new Date() } },
    )
  }
  // One line per assignment, not per retry of the same requestId.
  if (inserted.upsertedCount) {
    const { noteDelegation } = await import('./delegation-note')

    await noteDelegation(actor, channels.slice(0, 4), worker, 'assign_bot_task')
  }
  await dispatch(saved)

  return view((await botAssignments().findOne({ _id })) ?? saved)
}

export async function listBotAssignments(actor: ThreadActor, workerBotId?: string) {
  await requireChief(actor)
  const rows = await botAssignments()
    .find({
      userId: actor.userId,
      teamId: actor.teamId,
      coordinatorBotId: actor.sessionId,
      ...(workerBotId ? { workerBotId } : {}),
    })
    .sort({ updatedAt: -1 })
    .limit(50)
    .toArray()

  return { assignments: rows.map(view) }
}

export async function cancelBotAssignment(actor: ThreadActor, id: string) {
  await requireChief(actor)
  const row = await botAssignments().findOne({
    _id: id,
    userId: actor.userId,
    teamId: actor.teamId,
    coordinatorBotId: actor.sessionId,
  })

  if (!row) throw new Error('Assignment not found.')
  if (row.status === 'cancelled') return view(row)
  if (!row.dispatchedAt && (row.status === 'queued' || row.status === 'blocked')) {
    const result = await botAssignments().updateOne(
      {
        _id: id,
        status: row.status,
        dispatchedAt: { $exists: false },
        dispatchLease: { $exists: false },
      },
      { $set: { status: 'cancelled', updatedAt: new Date() } },
    )

    if (result.matchedCount) return { assignmentId: id, status: 'cancelled' }
    throw new Error('Assignment dispatch is in progress. Check again; no other work was stopped.')
  }
  if (!row.dispatchedAt || row.status !== 'queued')
    throw new Error(
      'Only a queued assignment can be cancelled here. Active work must be stopped by the person.',
    )
  const target = row.taskSessionId ?? row.workerBotId
  const queue = await listPendingUserMessages(row.userId, target)
  const match = queue.filter((entry) => entry.id === messageId(id))
  const taken = await takePendingUserMessages(row.userId, target, match)

  if (!taken.length)
    throw new Error('The assignment is no longer queued. No other work was stopped.')
  await botAssignments().updateOne(
    { _id: id, status: 'queued' },
    { $set: { status: 'cancelled', updatedAt: new Date() } },
  )

  return { assignmentId: id, status: 'cancelled' }
}

export { botAssignments } from './bot-assignment-store'
export type { BotAssignment } from './bot-assignment-store'
export { reportAssignment } from './bot-assignment-report'
export { recoverBotAssignments } from './bot-assignment-dispatch'
