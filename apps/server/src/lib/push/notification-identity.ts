import { botAvatarSchema } from '../agent/bot-avatars.ts'
import { isOpenAbProvider } from '../claude-code-preview/runtime-provider.ts'

import type { watcherCanRead } from './watchers'
import type { InputRequest } from '../agent/db/pending-decision'

export type PushConversation = Parameters<typeof watcherCanRead>[0] & {
  kind?: 'channel'
  avatar?: string
  agentRuntime?: string
  title?: string
  firstMessage?: string
  workspace?: { projectId?: string }
  watcherIds?: string[]
  inputRequests?: InputRequest[]
  archivedAt?: Date
  memberArchivedAt?: Record<string, Date>
}

/** Canonical Bot identity is a non-channel session with an avatar, as in /:sessionId/bot.
 * Runtime must be explicit here; its legacy Claude fallback is not identity evidence. */
export function notificationIdentity(session: {
  kind?: string
  avatar?: string | null
  agentRuntime?: unknown
}) {
  const isBot = session.kind !== 'channel' && session.avatar != null

  if (!isBot) return { isBot: false } as const

  return {
    isBot: true,
    ...(botAvatarSchema.safeParse(session.avatar).success ? { avatar: session.avatar } : {}),
    ...(isOpenAbProvider(session.agentRuntime) ? { provider: session.agentRuntime } : {}),
  } as const
}
