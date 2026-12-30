import { controlRegistry, registry } from './agent-chat-registry'
import { resolveConversationChatRuntime } from './conversation-chat-route'

import { getConversationBySessionId } from '@/lib/agent/db'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'

export async function prepareBotConnection(teamId: string, ownerId: string, botId: string) {
  const bot = await getConversationBySessionId(botId)

  if (
    !bot?.avatar ||
    bot.userId !== ownerId ||
    bot.teamId !== teamId ||
    bot.archivedAt ||
    !bot.agentRuntime ||
    !bot.runtimeId ||
    !parseLocalRuntimeId(bot.runtimeId)
  )
    return

  // Each dial goes through the ordinary device grant and presence checks. The
  // registries share concurrent opens only on the exact same authenticated route.
  await Promise.all(
    (['transport', 'control'] as const).map(async (purpose) => {
      const { endpoint } = await resolveConversationChatRuntime(teamId, bot, {
        userId: ownerId,
        purpose,
      })

      if (!endpoint.local) return
      const connections = purpose === 'control' ? controlRegistry : registry

      await connections.acquire(teamId, endpoint)
    }),
  )
}
