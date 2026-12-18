import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { normalizeConversationTriggerRun } from '@/lib/agent/conversation-trigger-run'
import { getConversationBySessionId } from '@/lib/agent/db'
import { agentTriggers } from '@/lib/agent/trigger-db'
import { verifiedTurn } from '@/lib/agent/verified-turn'
import { linkWorkQuestion } from '@/lib/agent/work-prompts'
import { withTransaction } from '@/lib/db'

import { stopWebsiteAccess } from './cancel'
import {
  credentials,
  deviceLabel,
  devices,
  event,
  hash,
  onlineSince,
  portalMatches,
  reportUrl,
  requests,
} from './store'
import { currentWork, executionBinding, ownerOf, privateWebsiteChat, runStopping } from './work'

import type { Access, Owner } from './store'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

// Resolve a tab from a recent native inspection. The caller cannot set a URL,
// credential, identity, device, selector, or submit endpoint.
export async function protectedTab(ctx: PreviewToolContext) {
  const loginUrl = reportUrl()

  if (
    !loginUrl ||
    !ctx.streamId ||
    !ctx.turnKey ||
    ctx.slackThread ||
    (ctx.activeChannelId && !(await privateWebsiteChat(ctx, ctx.sessionId, ctx.activeChannelId))) ||
    ctx.sharedChannel ||
    ctx.groupRoutineChannelId ||
    (ctx.conversationOwnerUserId && ctx.conversationOwnerUserId !== ctx.userId)
  )
    return
  const { teamId, userId, sessionId } = ctx
  const owner = { teamId, userId }
  const turn = await verifiedTurn(
    { ownerId: userId, teamId, sessionId },
    ctx.streamId,
    userId,
    ctx.turnKey,
  )

  if (!turn) return
  const conversation = await getConversationBySessionId(sessionId)
  const context = conversation?.claudeCodePreviewContext

  if (
    !conversation ||
    conversation.userId !== userId ||
    conversation.teamId !== teamId ||
    context?.activeTurnKey !== ctx.turnKey ||
    context.activeTurnStreamId !== ctx.streamId ||
    conversation.kind ||
    context.activeChannelId !== ctx.activeChannelId ||
    context.sharedChannel ||
    context.groupRoutineChannelId ||
    conversation.archivedAt ||
    conversation.workspace?.state === 'cancelled' ||
    context.activeTurnMessageId?.startsWith('work-answer-') ||
    context.activeWorkPromptId?.startsWith('work-answer-') ||
    /^(slack|discord|lark|mcp)/.test(conversation.metadata?.source ?? '')
  )
    return
  const candidates = await devices()
    .find({
      ...owner,
      state: 'ready',
      'portal.loginUrl': loginUrl,
      lastSeen: { $gte: onlineSince() },
    })
    .limit(2)
    .toArray()
  const [device] = candidates

  if (candidates.length !== 1 || !device?.portal) return
  let routine: Access['routine']

  // Private chat messages wake the Bot through the trigger queue without a Routine.
  // Group routines are excluded above and proactive runs still require a live binding.
  const triggered = context.activeTurnOrigin === 'trigger' || ctx.turnOrigin === 'trigger'

  if ((triggered && !context.activeChannelId) || turn.kind === 'proactive') {
    // A heartbeat on an older scheduled conversation is still a new occurrence.
    // Prefer the active server stream to any creation stamp on that conversation.
    const stamp = normalizeConversationTriggerRun(conversation.metadata)
    const active = await agentTriggers().findOne({
      ...owner,
      enabled: true,
      targetSessionId: sessionId,
      'heartbeatRun.streamId': turn.sourceStreamId,
    })
    const trigger =
      active ??
      (stamp?.fireId && ObjectId.isValid(stamp.id)
        ? await agentTriggers().findOne({ ...owner, enabled: true, _id: new ObjectId(stamp.id) })
        : null)
    const occurrence = active
      ? (active.heartbeatRun?.occurrence ??
        active.heartbeatOccurrence ??
        active.heartbeatRun?.streamId)
      : stamp?.fireId

    if (!trigger || trigger.executionAuthorizationStatus === 'invalid' || !occurrence) return
    routine = { id: trigger._id.toHexString(), occurrence, revision: trigger.configRevision ?? 0 }
  }
  const workId = hash(
    JSON.stringify([
      teamId,
      userId,
      sessionId,
      routine?.id,
      routine?.occurrence ??
        context.activeWorkPromptId ??
        context.activeTurnMessageId ??
        ctx.turnKey,
    ]),
  )
  const contextId = hash(
    JSON.stringify([
      device._id,
      device.sessionTag,
      device.portal.document,
      ctx.activeChannelId,
      loginUrl,
      workId,
      ctx.turnKey,
    ]),
  )

  return {
    ...owner,
    sessionId,
    ...(ctx.activeChannelId ? { privateChatId: ctx.activeChannelId } : {}),
    runId: ctx.streamId,
    workId,
    contextId,
    deviceId: device._id,
    deviceSession: device.sessionTag,
    binding: executionBinding(conversation),
    botId: conversation.avatar ? sessionId : (conversation.parentSessionId ?? sessionId),
    ...(conversation.runtimeId ? { runtimeId: conversation.runtimeId } : {}),
    ...(routine ? { routine } : {}),
    document: device.portal.document,
    origin: new URL(loginUrl).origin,
  }
}

export async function requestAccess(
  ctx: PreviewToolContext,
  tab: string | undefined,
  purpose: string,
) {
  const target = await protectedTab(ctx)

  if (!target || (tab !== undefined && target.contextId !== tab)) return 'unavailable'
  const now = new Date()
  const row: Access = {
    ...target,
    _id: `website-${randomUUID()}`,
    purpose,
    status: 'pending',
    revision: 1,
    createdAt: now,
    expiresAt: new Date(now.getTime() + 86_400_000),
    ...(target.routine ? { overlapKey: target.routine.id } : {}),
  }

  if (!(await currentWork(row))) return 'unavailable'
  try {
    await withTransaction(async (session) => {
      await requests().insertOne(row, { session })
      await event(session, row, 'requested', undefined, row)
    })
  } catch (err) {
    if ((err as { code?: number }).code !== 11000) throw err
    const existing = await requests().findOne({
      ...ownerOf(row),
      sessionId: row.sessionId,
      workId: row.workId,
    })

    if (!existing) return 'overlap'

    return ['approved', 'pending', 'executing'].includes(existing.status)
      ? 'waiting'
      : existing.status
  }
  // Stop may have checked for pending work just before the insert committed.
  if (runStopping(row)) {
    await stopWebsiteAccess({ _id: row._id })

    return 'cancelled'
  }
  await linkWorkQuestion(row.userId, row.sessionId, row.runId, row._id)

  return 'waiting'
}

export const matches = (row: Access) => ({
  ...ownerOf(row),
  deviceId: row.deviceId,
  origin: row.origin,
  loginUrl: reportUrl(),
  status: 'enabled' as const,
  missing: { $ne: true },
  pending: { $exists: false },
})

export async function pendingAccess(owner: Owner) {
  const rows = await requests()
    .find({ ...owner, status: { $in: ['pending', 'approved', 'executing'] } })
    .sort({ createdAt: -1 })
    .toArray()

  return (
    await Promise.all(
      rows.map(async (row) => {
        const conversation = await currentWork(row)

        if (
          !conversation ||
          !reportUrl() ||
          (row.status !== 'executing' && row.expiresAt <= new Date())
        )
          return
        const [device, choices, bot] = await Promise.all([
          devices().findOne({ ...owner, _id: row.deviceId }),
          credentials().find(matches(row)).sort({ name: 1, _id: 1 }).toArray(),
          row.botId === row.sessionId ? conversation : getConversationBySessionId(row.botId),
        ])

        return {
          id: row._id,
          revision: row.revision,
          sessionId: row.privateChatId ?? row.sessionId,
          origin: row.origin,
          loginUrl: reportUrl(),
          purpose: row.purpose,
          device: deviceLabel(row.deviceId),
          deviceId: row.deviceId,
          bot:
            bot?.userId === row.userId && bot.teamId === row.teamId
              ? bot.title
              : conversation.title,
          work: conversation.title,
          routine: Boolean(row.routine),
          status: row.status,
          stopping: Boolean(row.stopRequestedAt),
          available: portalMatches(device, row),
          expiresAt: row.expiresAt,
          createdAt: row.createdAt,
          accounts: choices.map((account) => ({
            id: account._id,
            revision: account.revision,
            version: account.version,
            name: account.name,
            maskedUsername: account.maskedUsername,
          })),
          selectedId: row.selected?.id,
        }
      }),
    )
  ).filter((entry) => Boolean(entry))
}
