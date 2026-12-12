import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity/teams'

import { isPrivateDestination, liveChief } from './chief-store'
import { postText } from './db/channels'
import { agentConversations, agentMessages } from './db/shared'
import { proactiveRoutineFilter } from './proactive'
import { reportSource } from './proactive-access'
import { markProactiveNotUrgent } from './proactive-routine'
import { proactiveDeliveries, proactiveReports } from './proactive-store'
import { privateBotChatId } from './proactive-turn'
import { confirmWatch, deleteWatch, proactiveWatches } from './proactive-watches'
import { agentTriggers } from './trigger-db'
import { controlWorkspaceGoal, workspaceGoals } from './workspace-goals'

import type { Audience } from './chief-store'

const unavailable = () =>
  new AppError(404, 'briefing_unavailable', 'This update is no longer available.')

export async function mappedItems(scope: Audience, dmChannelId: string, messageId: string) {
  const { teamId, ownerId } = scope

  if (!(await getTeamMembership(ownerId, teamId))) throw unavailable()
  const channel = await agentConversations().findOne({
    sessionId: dmChannelId,
    teamId,
    userId: ownerId,
    chiefPrivate: true,
    generalAccess: 'none',
    kind: 'channel',
    archivedAt: { $exists: false },
    external: { $exists: false },
    group: { $ne: true },
  })

  if (!channel) throw unavailable()
  const delivery = await proactiveDeliveries().findOne({
    teamId,
    ownerId,
    dmChannelId,
    messageId,
    state: 'persisted',
  })

  if (!delivery || !isPrivateDestination(channel, scope, delivery.chiefBotId)) throw unavailable()
  const message = await agentMessages().findOne({
    userId: ownerId,
    sessionId: dmChannelId,
    messageId,
    'metadata.sender.id': delivery.chiefBotId,
    'metadata.sender.type': 'agent',
    'metadata.source': 'agent.thread',
  })

  if (!message) throw unavailable()
  // The receipt keeps the committed order. Summary copies are removed after append.
  const paragraphs = postText(message.parts).split('\n\n')
  const lines = paragraphs.slice(delivery.kind === 'digest' || delivery.kind === 'urgent' ? 1 : 0)
  const rows = await proactiveReports()
    .find({
      teamId,
      ownerId,
      _id: { $in: delivery.reportIds },
      deliveryId: delivery._id,
      status: 'delivered',
    })
    .toArray()

  return Promise.all(
    delivery.reportIds.map(async (id, index) => {
      const row = rows.find((item) => item._id === id)

      if (!row) return null
      const bot = await reportSource(row, new Date())

      return bot
        ? {
            row,
            messageId,
            index,
            bot,
            self: delivery.chiefBotId === row.sourceBotId,
            urgent: delivery.kind === 'urgent' && row.priority === 'urgent',
            excerpt: lines.length === delivery.reportIds.length ? lines[index] : undefined,
          }
        : null
    }),
  )
}

export async function briefingItems(scope: Audience, dmChannelId: string, messageId: string) {
  const { teamId, ownerId } = scope
  const mapped = await mappedItems(scope, dmChannelId, messageId)
  const items = await Promise.all(
    mapped.map(async (item, index) => {
      if (!item) return null
      const { row, bot } = item
      const { watchId, goalId, questionId } = row.refs
      const goal = goalId
        ? await workspaceGoals().findOne({
            _id: goalId,
            teamId,
            ownerId,
            sessionId: bot.sessionId,
            state: { $in: ['active', 'paused'] },
          })
        : null
      const watch = watchId
        ? await proactiveWatches().findOne({
            _id: new ObjectId(watchId),
            teamId,
            ownerId,
            botSessionId: bot.sessionId,
          })
        : null
      const alert =
        item.urgent &&
        (await agentTriggers().findOne({
          ...proactiveRoutineFilter(teamId, ownerId, bot.sessionId),
          'proactive.notUrgent.key': { $ne: row.topic },
        }))

      return {
        index,
        name: bot.title,
        sourceSessionId: bot.sessionId,
        discuss: !item.self,
        ...(goal ? { goalRevision: goal.revision } : {}),
        ...(watch
          ? { watch: true, confirm: watch.severity === 'alert' && !watch.confirmedAt }
          : {}),
        ...(alert ? { feedback: true } : {}),
        ...(questionId ? { questionId } : {}),
      }
    }),
  )

  return { items: items.filter((item) => item !== null) }
}

export async function actOnBriefing(
  scope: Audience,
  dmChannelId: string,
  messageId: string,
  index: number,
  action: 'stop' | 'remove' | 'confirm' | 'not_urgent' | 'open',
  revision?: number,
) {
  const { teamId, ownerId } = scope
  const item = (await mappedItems(scope, dmChannelId, messageId))[index]

  if (!item) throw unavailable()
  const { row, bot } = item
  const { watchId, goalId } = row.refs

  if (action === 'open') {
    const chatId = await privateBotChatId(teamId, ownerId, bot.sessionId)

    return {
      sessionId: chatId ?? bot.sessionId,
      ...(row.refs.questionId ? { questionId: row.refs.questionId } : {}),
    }
  }
  if (action === 'stop' && goalId && revision)
    await controlWorkspaceGoal({ teamId, ownerId, sessionId: bot.sessionId }, goalId, {
      expected_revision: revision,
      state: 'stopped',
    })
  else if (action === 'confirm' && watchId) await confirmWatch(bot.sessionId, watchId)
  else if (action === 'remove' && watchId) await deleteWatch(bot.sessionId, watchId)
  else if (action === 'not_urgent' && item.urgent) {
    const routine = await agentTriggers().findOne(
      proactiveRoutineFilter(teamId, ownerId, bot.sessionId),
    )

    if (!routine) throw unavailable()
    await markProactiveNotUrgent(
      routine._id.toHexString(),
      { teamId, userId: ownerId },
      row.topic,
      row,
    )
  } else throw unavailable()

  return { ok: true }
}
