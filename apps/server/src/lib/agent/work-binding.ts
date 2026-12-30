import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { resolveProjectComputer } from './projects/host'
import { requireProject } from './projects/store'
import { assertProjectRuntime } from './projects/computer'
import type { AgentConversation } from './db'
import type { ThreadActor } from './thread-bridge'

export type Review = {
  criteria: string[]
  state: 'watching' | 'reviewing' | 'paused' | 'blocked' | 'cancelled' | 'done' | 'taken_over'
  revision?: string
  feedback?: string
  outcome?: string
  nextCheck?: Date
  runId?: string
  evidence?: string
  inspected?: boolean
  since?: Date
  promptId?: string
  pendingFeedback?: { messageId: string; text: string }
  wakeId?: string
  wokeAt?: Date
  previous?: string[]
  retry?: number
  attempts: number
  version: number
}

export type WorkLink = {
  _id: string
  userId: string
  teamId: string
  sourceId: string
  originId: string
  originMessageId?: string
  targetId: string
  projectId?: string
  workspaceId?: string
  action: 'create' | 'send' | 'assignment' | 'direct'
  requestId: string
  messageId: string
  questionIds?: string[]
  answerTurns?: string[]
  signature: string
  createdAt: Date
  acceptedAt?: Date
  status?: 'started' | 'queued'
  lease?: { key: string; until: Date }
  failedAt?: Date
  executionFailedAt?: Date
  review?: Review
}
export const workLinks = () => db().collection<WorkLink>('agent_work_links')
export async function setupWorkLinks() {
  await workLinks().createIndex({ userId: 1, teamId: 1, originId: 1, createdAt: -1, _id: -1 })
  await workLinks().createIndex({ userId: 1, teamId: 1, targetId: 1, createdAt: -1 })
  await workLinks().createIndex({
    userId: 1,
    teamId: 1,
    originId: 1,
    sourceId: 1,
    targetId: 1,
    createdAt: -1,
    _id: -1,
  })
  await workLinks().createIndex({ 'review.state': 1, 'review.nextCheck': 1 }, { sparse: true })
  await workLinks().createIndex({ 'review.wakeId': 1 }, { sparse: true })
}
export const digest = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const unavailable = () =>
  new AppError(403, 'work_unavailable', 'Private or unavailable. Ask the owner in a private chat.')
export const conflict = () =>
  new AppError(
    409,
    'work_request_conflict',
    'This requestId identifies other work. Look up the original action before retrying.',
  )

export async function assertWorkTarget(actor: ThreadActor, target: AgentConversation) {
  if (
    target.userId !== actor.userId ||
    target.teamId !== actor.teamId ||
    target.kind === 'channel' ||
    target.archivedAt ||
    target.sessionId === actor.sessionId
  )
    throw unavailable()
  if (!target.workspace?.projectId) return
  const project = await requireProject(
    { ownerId: actor.userId, teamId: actor.teamId },
    target.workspace.projectId,
  )

  if (project.archivedAt || project.unregisteredAt) throw unavailable()
  await resolveProjectComputer(
    { ownerId: actor.userId, teamId: actor.teamId },
    project.computer.deviceId,
    project.computer.ownerId,
  )
  assertProjectRuntime(target.workspace, target.runtimeId)
  if (
    project.computer.deviceId !== target.workspace.computer?.deviceId ||
    project.computer.ownerId !== target.workspace.computer.ownerId
  )
    throw unavailable()
}
