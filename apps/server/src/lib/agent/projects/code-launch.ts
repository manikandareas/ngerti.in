import { createHash, randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { agentMessages } from '../db/shared'
import { codeQueue } from '../code-queue-store'
import type { AgentChatBody } from '@/routes/agent/types'

type Intent = {
  _id: string
  teamId: string
  userId: string
  sessionId: string
  messageId: string
  streamId: string
  projectId: string
  projectRevision: number
  fingerprint: string
  followup?: true
  createdAt: Date
  binding?: { key: string; until: Date }
  dispatch?: { key: string; at: Date }
  accepted?: 'queued' | 'started'
}
const launches = () => db().collection<Intent>('agent_code_launches')

export const codeLaunchReceipts = (userId: string, teamId: string, sessionIds: string[]) =>
  launches()
    .find(
      { userId, teamId, sessionId: { $in: sessionIds }, followup: { $ne: true } },
      { projection: { sessionId: 1, accepted: 1, dispatch: 1, binding: 1 } },
    )
    .toArray()

const fingerprint = (body: AgentChatBody, followup?: { projectId: string; workspaceId: string }) =>
  createHash('sha256')
    .update(
      JSON.stringify(
        {
          ...(followup ? { followup, sessionId: body.id } : {}),
          codeBot: body.codeBot,
          workspace: body.workspace,
          runtimeId: body.runtimeId,
          agentRuntime: body.agentRuntime,
          providerConnectionId: body.providerConnectionId,
          initialSessionConfig: body.initialSessionConfig,
          permissionMode: body.permissionMode,
          credentialAccess: body.credentialAccess,
          messages: body.messages.map((message) => ({
            id: message.id,
            role: message.role,
            parts: message.parts,
            metadata: message.metadata,
          })),
        },
        (_, value) =>
          value && typeof value === 'object' && !Array.isArray(value)
            ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)))
            : value,
      ),
    )
    .digest('hex')

// The first stream is the request identity. Its digest is reserved before planning
// a worktree, so a retry cannot choose another checkout or billing source.
export async function codeLaunch(
  body: AgentChatBody,
  userId: string,
  teamId: string,
  streamId: string,
  projectRevision: number,
  existing: boolean,
  followup?: { projectId: string; workspaceId: string },
) {
  const sessionId = body.id
  const message = body.messages[0]
  const projectId = followup?.projectId ?? body.workspace?.projectId

  if (
    body.messages.length !== 1 ||
    message?.role !== 'user' ||
    !message.id ||
    !projectId ||
    !body.streamId ||
    !body.runtimeId
  )
    throw new AppError(
      400,
      'invalid_code_launch',
      'Send one initial message with stable message, task and stream identifiers.',
    )
  const _id = followup ? streamId : sessionId
  const signature = fingerprint(body, followup)
  const candidate: Intent = {
    _id,
    userId,
    teamId,
    sessionId,
    streamId,
    messageId: message.id,
    projectId,
    ...(followup ? { followup: true as const } : {}),
    projectRevision,
    fingerprint: signature,
    createdAt: new Date(),
  }

  if (!existing || followup) {
    try {
      await launches().updateOne({ _id }, { $setOnInsert: candidate }, { upsert: true })
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error
    }
  }
  const row = await launches().findOne({ _id, userId, teamId })

  if (!row || row.fingerprint !== signature || row.streamId !== streamId)
    throw new AppError(
      409,
      'code_launch_conflict',
      'That request ID belongs to a different message or execution selection.',
    )
  const accepted = async () => {
    if (row.accepted) return row.accepted
    if (!row.dispatch) return undefined
    const queue = await codeQueue(userId, sessionId)

    if (
      [...(queue?.items ?? []), ...(queue?.delivering ?? [])].some(
        (item) => item.id === row.messageId,
      )
    )
      return 'queued'
    // Preparation also persists the user message. Only a subsequent response
    // proves that this launch progressed beyond that step.
    if (
      await agentMessages().findOne(
        {
          userId,
          sessionId,
          ...(followup ? { messageId: row.messageId } : { role: 'assistant' as const }),
        },
        { projection: { _id: 1 } },
      )
    )
      return 'started'
    if (Date.now() - row.dispatch.at.getTime() < 60000) return 'preparing'
    throw new AppError(
      409,
      'code_launch_unconfirmed',
      'Check the existing task before retrying. The previous launch has not been confirmed.',
    )
  }
  const token = randomUUID()

  return {
    accepted: await accepted(),
    prepare: async () => {
      if (existing) return true

      return Boolean(
        (
          await launches().updateOne(
            {
              _id,
              userId,
              teamId,
              accepted: { $exists: false },
              dispatch: { $exists: false },
              $or: [{ binding: { $exists: false } }, { 'binding.until': { $lte: new Date() } }],
            },
            { $set: { binding: { key: token, until: new Date(Date.now() + 60000) } } },
          )
        ).modifiedCount,
      )
    },
    bound: async () => {
      if (!existing)
        await launches().updateOne(
          { _id, userId, teamId, 'binding.key': token },
          { $unset: { binding: '' } },
        )
    },
    claim: async () =>
      Boolean(
        (
          await launches().updateOne(
            { _id, userId, teamId, dispatch: { $exists: false }, accepted: { $exists: false } },
            { $set: { dispatch: { key: token, at: new Date() } } },
          )
        ).modifiedCount,
      ),
    acknowledge: async (accepted: 'started' | 'queued') => {
      await launches().updateOne(
        { _id, userId, teamId, 'dispatch.key': token },
        { $set: { accepted }, $unset: { dispatch: '' } },
      )
    },
    refused: async () => {
      await launches().updateOne(
        { _id, userId, teamId, 'dispatch.key': token },
        { $unset: { dispatch: '' } },
      )
    },
  }
}
