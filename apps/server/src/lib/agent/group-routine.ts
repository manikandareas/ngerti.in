import { AppError } from '@/lib/errors'

import { getConversationBySessionId } from './db'

import type { AgentConversation } from './db'

export async function resolveGroupRoutineBot(group: AgentConversation, executor: string) {
  if (
    group.kind !== 'channel' ||
    !group.group ||
    group.external ||
    group.archivedAt ||
    !group.teamId
  )
    return null

  const members = group.agentSessionIds ?? []
  const candidates =
    executor === 'auto' ? [...new Set([group.leadAgentSessionId, ...members])] : [executor]

  for (const id of candidates) {
    if (!id || !members.includes(id)) continue
    const bot = await getConversationBySessionId(id)

    if (
      bot?.avatar &&
      !bot.archivedAt &&
      bot.kind !== 'channel' &&
      bot.teamId === group.teamId &&
      bot.userId === group.userId
    )
      return bot
  }

  return null
}

export async function requireGroupRoutineExecutor(group: AgentConversation, value: unknown) {
  const executor = value === undefined ? 'auto' : value

  if (typeof executor !== 'string' || !(await resolveGroupRoutineBot(group, executor))) {
    throw new AppError(
      409,
      'routine_executor_unavailable',
      'Choose an active Bot you own in this Group Chat',
    )
  }

  return executor
}
