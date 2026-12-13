import { decisionReplyOf } from './decision-reply'
import type { AgentChatBody } from './types'
import type { AgentConversation, AgentCredentialAccess } from '@/lib/agent/db'
import type { QueuedChatTurn } from '@/lib/agent/pending-message-types'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import type { UIMessage } from 'ai'
import type { Context } from 'hono'

export type QueueableChat = {
  body: AgentChatBody
  conversation: AgentConversation | null
  runOwnerUserId: string
  userId: string
  streamId: string
  readOnlyResume: boolean
  clientView: UIMessage[]
  snapshot: SessionExecutionState | undefined
  context: Omit<QueuedChatTurn, 'streamId' | 'message' | 'credentialAccess'>
  credentialAccess: AgentCredentialAccess | undefined
  /** Its Box is offline and resuming: the message waits in the queue for it. */
  runtimeOffline?: boolean
}

/** The per-turn desktop context a queued send runs with later. */
export function queuedChatContext(
  c: Context,
  locale: string,
  body: Pick<AgentChatBody, 'clientCapabilities' | 'decisionReplyTo'>,
  kubeContext: string | undefined,
): QueueableChat['context'] {
  const diagramId = c.req.header('X-Atlas-Diagram-Id')?.trim()
  const capabilities = body.clientCapabilities
  const decisionReplyTo = decisionReplyOf(body)

  return {
    locale,
    localTools: capabilities?.localTools === true,
    ...(capabilities?.secretCard === true ? { secretCard: true } : {}),
    ...(decisionReplyTo ? { decisionReplyTo } : {}),
    currentUrl:
      c.req.header('X-Atlas-Url') ?? c.req.header('referer') ?? c.req.header('origin') ?? null,
    ...(kubeContext ? { kubeContext } : {}),
    ...(diagramId ? { diagramId } : {}),
  }
}

export function messageText(message: UIMessage): string {
  return message.parts
    .flatMap((part) => (part.type === 'text' && part.text ? [part.text] : []))
    .join('\n\n')
}
