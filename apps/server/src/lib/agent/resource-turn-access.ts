import { getConversationBySessionId } from './db'
import { resourceCredentialAllowed } from './session-resource-lookup'
import type { SessionResource } from './session-resources'

export type ResourceTurn = {
  sessionId: string
  resourceId: string
  messageId: string
  watchDigest?: string
  summary: string
}

export async function authorizedResourceTurn(data: ResourceTurn) {
  const conversation = await getConversationBySessionId(data.sessionId)
  const resource: SessionResource | undefined = conversation?.linkedResources?.find(
    (entry) => entry.id === data.resourceId,
  )

  if (!conversation || !resource || !(await resourceCredentialAllowed(conversation, resource)))
    return null

  if (
    conversation.archivedAt ||
    resource.watch?.mode === 'off' ||
    resource.watch?.mode === 'notify' ||
    (data.watchDigest &&
      (resource.watch?.digest !== data.watchDigest || resource.watch?.paused === 'access'))
  )
    return null

  return { conversation, resource }
}
