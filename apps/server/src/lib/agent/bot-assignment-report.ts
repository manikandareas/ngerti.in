import { getTeamMembership } from '@/lib/identity'
import { ownedBot } from './bot-management'
import { agentMessages, agentConversations, getConversationBySessionId } from './db'
import { taskReportKey, taskReports, taskReportDelivery } from './task-reports'
import { enqueueTaskReport } from './thread-queue'
import type { TaskStatus, TaskReport } from './task-reports'
import type { ThreadActor } from './thread-bridge'

import { botAssignments, messageId } from './bot-assignment-store'

export async function reportAssignment(
  actor: ThreadActor,
  input: {
    assignmentId: string
    reportId: string
    status: TaskStatus
    summary: string
  },
) {
  if (!(await getTeamMembership(actor.userId, actor.teamId)))
    throw new Error('Workspace membership is required.')
  const row = await botAssignments().findOne({
    _id: input.assignmentId,
    userId: actor.userId,
    teamId: actor.teamId,
    $or: [
      { taskSessionId: actor.sessionId },
      { workerBotId: actor.sessionId, taskSessionId: { $exists: false } },
    ],
    status: { $ne: 'cancelled' },
  })

  if (row) {
    await ownedBot(actor, row.workerBotId)
    if (row.taskSessionId) {
      const task = await getConversationBySessionId(actor.sessionId)

      if (
        !task ||
        task.userId !== actor.userId ||
        task.teamId !== actor.teamId ||
        task.archivedAt ||
        task.parentSessionId !== row.workerBotId ||
        task.projectAssignment?.assignmentId !== row._id ||
        task.projectAssignment.workerBotId !== row.workerBotId
      )
        throw new Error('Only the assigned specialist Task can report this assignment.')
    }
  }
  if (
    !row ||
    !(await agentMessages().findOne(
      { sessionId: actor.sessionId, userId: actor.userId, messageId: messageId(row._id) },
      { projection: { _id: 1 } },
    ))
  )
    throw new Error('Only the Bot that received this assignment can report it.')
  const id = taskReportKey(
    actor.userId,
    actor.teamId,
    actor.sessionId,
    `${row._id}:${input.reportId}`,
  )
  const entry: TaskReport = {
    _id: id,
    userId: actor.userId,
    teamId: actor.teamId,
    sessionId: actor.sessionId,
    parentSessionId: row.coordinatorBotId,
    promptMessageId: messageId(row._id),
    reportId: input.reportId,
    assignmentId: row._id,
    status: input.status,
    summary: input.summary,
    createdAt: new Date(),
  }

  await taskReports().updateOne({ _id: id }, { $setOnInsert: entry }, { upsert: true })
  const saved = await taskReports().findOne({ _id: id })

  if (!saved || saved.status !== input.status || saved.summary !== input.summary)
    throw new Error('This reportId identifies a different report.')
  await botAssignments().updateOne(
    {
      _id: row._id,
      status: { $ne: 'cancelled' },
      $or: [{ 'report.at': { $exists: false } }, { 'report.at': { $lte: saved.createdAt } }],
    },
    {
      $set: {
        status: saved.status,
        report: { at: saved.createdAt, summary: saved.summary },
        updatedAt: new Date(),
      },
    },
  )
  if (row.taskSessionId)
    await agentConversations().updateOne(
      {
        sessionId: row.taskSessionId,
        userId: row.userId,
        teamId: row.teamId,
        'projectAssignment.assignmentId': row._id,
        parentSessionId: row.workerBotId,
        $or: [
          { 'taskReport.at': { $exists: false } },
          { 'taskReport.at': { $lte: saved.createdAt } },
        ],
      },
      {
        $set: {
          taskReport: { id, status: saved.status, summary: saved.summary, at: saved.createdAt },
        },
      },
    )
  if (!saved.deliveredAt && !saved.droppedAt) {
    await enqueueTaskReport(id)
    await taskReports().updateOne({ _id: id }, { $set: { enqueuedAt: new Date() } })
  }

  return { assignmentId: row._id, status: saved.status, delivery: taskReportDelivery(saved) }
}
