import { CHANNEL_DECISION_SENDER } from '@/lib/agent/db/channel-notes'
import { agentMessages } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import { removePendingUserMessage } from '@/lib/agent/pending-messages'
import { withTransaction } from '@/lib/db'

import { matches } from './access'
import {
  credentials,
  devices,
  event,
  hash,
  portalMatches,
  reportUrl,
  requests,
  unavailable,
} from './store'
import { continuationId, currentWork, ownerOf } from './work'

import type { Access, Outcome, Owner, Report } from './store'

export type Receipt =
  { status: 'completed'; report: Report } | { status: Exclude<Outcome, 'completed'> }

export async function nativeWork(owner: Owner, deviceId: string) {
  const scope = { ...owner, deviceId }
  // An executing request can only ask for a receipt. Never deliver its grant again.
  const [approved, outstanding] = await Promise.all([
    requests().findOne(
      { ...scope, status: 'approved', expiresAt: { $gt: new Date() } },
      { sort: { decidedAt: 1 } },
    ),
    requests()
      .find(
        { ...scope, status: { $in: ['executing', 'unknown'] }, receiptAt: { $exists: false } },
        { projection: { operationId: 1 } },
      )
      .sort({ startedAt: 1 })
      .limit(8)
      .toArray(),
  ])

  return {
    ...(approved && reportUrl()
      ? { grant: { id: approved._id, contextId: approved.contextId, document: approved.document } }
      : {}),
    outstanding: outstanding.map((row) => ({ id: row._id, operationId: row.operationId })),
  }
}

export async function checkOperation(
  owner: Owner,
  loginSession: string,
  proof: string,
  id: string,
  operationId: string,
) {
  const deviceId = hash(proof)
  const row = await requests().findOne({
    ...owner,
    _id: id,
    deviceId,
    deviceSession: hash(loginSession),
    operationId,
    status: 'executing',
    stopRequestedAt: { $exists: false },
    expiresAt: { $gt: new Date() },
  })

  if (!row?.selected || !(await currentWork(row))) unavailable()
  const { id: credentialId, slot, version, revision } = row.selected
  // A valid, bound in-flight check is itself a heartbeat. The desktop owns
  // the input lease and cannot run a separate sync while verifying an OTP.
  const device = await devices().findOneAndUpdate(
    { ...owner, _id: deviceId, sessionTag: row.deviceSession, state: 'ready' },
    { $set: { lastSeen: new Date() } },
    { returnDocument: 'after' },
  )

  if (
    !portalMatches(device, row) ||
    !(await credentials().findOne({ ...matches(row), _id: credentialId, slot, version, revision }))
  )
    unavailable()

  return { valid: true }
}

export async function receiveOutcome(
  owner: Owner,
  proof: string,
  id: string,
  operationId: string,
  result: Receipt,
) {
  await recordOutcome({ ...owner, _id: id, deviceId: hash(proof), operationId }, result, true)
}

export async function recordOutcome(
  binding: Owner & { _id: string; deviceId: string; operationId: string },
  result: Receipt,
  fromDevice: boolean,
) {
  await withTransaction(async (session) => {
    const row = await requests().findOne(binding, { session })

    if (!row?.selected) unavailable()
    const at = new Date()

    if (row.status === result.status) {
      if (!row.receiptAt && fromDevice)
        await requests().updateOne(binding, { $set: { receiptAt: at } }, { session })

      return
    }
    const reconciled = row.status === 'unknown'

    if (row.status !== 'executing' && !(reconciled && fromDevice)) unavailable()
    // A stop is intent only. Keep the receipt but withhold all further delivery.
    const url = reportUrl()
    const stopped =
      Boolean(row.stopRequestedAt) ||
      !url ||
      new URL(url).origin !== row.origin ||
      !(await currentWork(row))
    const deliver = !stopped && !row.resumedAt
    const changes: Partial<Access> = {
      status: result.status,
      finishedAt: at,
      ...(fromDevice ? { receiptAt: at } : {}),
      ...(reconciled ? { reconciledAt: at } : {}),
      ...(deliver ? { wakeAfter: at } : {}),
      ...(stopped && !row.stopRequestedAt ? { stopRequestedAt: at } : {}),
      ...(result.status === 'completed' && !stopped ? { report: result.report } : {}),
    }

    await requests().updateOne(
      { ...binding, revision: row.revision },
      {
        $set: changes,
        $inc: { revision: 1 },
        $unset: { overlapKey: '', ...(stopped ? { wakeAfter: '' as const } : {}) },
      },
      { session },
    )
    if (result.status === 'completed') {
      await credentials().updateOne(
        { ...ownerOf(row), _id: row.selected.id, slot: row.selected.slot },
        { $set: { lastUsedAt: at } },
        { session },
      )
    }
    if (reconciled) await event(session, row, 'reconciled', row.selected.id, row)
    await event(session, row, result.status, row.selected.id, row)
  })
}

export function outcomeNotice(row: Access, privateTask: boolean) {
  // Only constrained, typed task output crosses this boundary. No free text from the site or Bot.
  const report = row.report
  const detail =
    privateTask && row.status === 'completed' && report
      ? ` Attendance for ${String(report.year)}-${String(report.month).padStart(2, '0')}: ${String(report.presentDays)} days present, ${String(report.absentDays)} absent.`
      : ''
  const status = privateTask
    ? row.status
    : row.status === 'completed'
      ? 'completed privately'
      : 'unavailable'

  return `The protected attendance report request is ${status}.${detail} The session is closed. Continue the original work only as far as this result allows. Do not repeat the sign-in, request login fields, or infer that any other action was approved.`
}

export async function resumeWebsiteWork(id: string) {
  const row = await requests().findOneAndUpdate(
    {
      _id: id,
      wakeAfter: { $lte: new Date() },
      stopRequestedAt: { $exists: false },
    },
    { $set: { wakeAfter: new Date(Date.now() + 60_000) } },
  )

  if (!row) return
  const messageId = continuationId(row)
  const { sessionId, userId } = row
  const delivered = await agentMessages().findOne(
    { sessionId, userId, messageId },
    { projection: { _id: 1 } },
  )

  if (delivered) {
    await requests().updateOne(
      { _id: id },
      {
        $set: { resumedAt: row.resumedAt ?? new Date() },
        $unset: { wakeAfter: '' },
      },
    )

    return
  }
  const conversation = await currentWork(row)

  if (!conversation) {
    await removePendingUserMessage(userId, sessionId, messageId)
    await requests().updateOne(
      { _id: id },
      {
        $set: { stopRequestedAt: new Date() },
        $unset: { wakeAfter: '' },
      },
    )

    return
  }
  const { startConversationTurn } = await import('@/lib/agent/conversation-turn')

  if (
    !(await requests().findOne({
      _id: id,
      revision: row.revision,
      stopRequestedAt: { $exists: false },
    }))
  )
    return
  // The Bot may be serving another chat when the receipt arrives. currentWork
  // verified the bound DM, and the queue rechecks it before starting that turn.
  const privateTask =
    Boolean(row.privateChatId) ||
    (!conversation.originChannelIds?.length &&
      !conversation.claudeCodePreviewContext?.sharedChannel &&
      !conversation.claudeCodePreviewContext?.activeChannelId &&
      (conversation.chiefPrivate || conversation.generalAccess === 'none') &&
      !conversation.participantIds?.length)
  const { run } = await startConversationTurn(
    {
      ...ownerOf(row),
      targetSessionId: row.sessionId,
      messageId,
      locale: conversation.metadata?.locale ?? 'en-US',
      queueOnly: true,
      ...(row.privateChatId
        ? { websiteReply: { requestId: row._id, channelId: row.privateChatId } }
        : {}),
    },
    conversation,
    outcomeNotice(row, privateTask) +
      (row.privateChatId && privateTask
        ? ` Reply only in the original private chat ${row.privateChatId} using channel_post.`
        : ''),
    'agent.resource',
    systemSender(row.privateChatId ? CHANNEL_DECISION_SENDER : 'website-sign-in', 'Ngertiin'),
  )

  await run
  // Queue admission and durable delivery are distinct. Retain the retry until
  // the deterministic message is persisted, even with an in-memory local queue.
  const updated = await requests().updateOne(
    { _id: id, stopRequestedAt: { $exists: false } },
    { $set: { resumedAt: row.resumedAt ?? new Date() } },
  )

  if (!updated.matchedCount) await removePendingUserMessage(userId, sessionId, messageId)
}
