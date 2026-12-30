import { liveAttachment } from '@/lib/agent/db/shared'
import { sameRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { controlRegistry } from './agent-chat-registry'
import { resolveConversationChatRuntime } from './conversation-chat-route'
import { abandonPendingPreviewWaits } from './decision-waiter'
import { OpenAbAcpClient } from './openab-acp-client'
import { OpenAbRpcError } from './openab-acp-errors'
import { parseSessionExecutionState } from './runtime-execution-snapshot'
import { rememberRuntimeState } from './runtime-state-store'
import { withSessionDesktops } from './session-desktops'
import type { SessionExecutionState } from './runtime-execution-snapshot'
import type { AgentConversation } from '@/lib/agent/db'

/** No live session to report on: the next prompt starts or restores one. */
export const READY_FOR_NEXT_MESSAGE: SessionExecutionState = {
  state: 'dormant',
  schemaVersion: 2,
  phase: 'dormant',
  actions: { send: true, cancel: false, steer: false, reply: false },
}

/** A read-only control connection: never resume, restore, prompt, or claim an output sink. */
type ExecutionStateConversation = Pick<
  AgentConversation,
  | 'teamId'
  | 'sessionId'
  | 'userId'
  | 'agentRuntime'
  | 'runtimeId'
  | 'claudeCodePreview'
  | 'runtimeMigration'
> &
  Partial<Pick<AgentConversation, 'kind' | 'messageCount'>>

/** The runtime's own state, plus the desktops the conversation holds on its Box. */
export async function conversationExecutionState(
  conversation: ExecutionStateConversation,
): Promise<SessionExecutionState> {
  if (conversation.kind === 'channel') return READY_FOR_NEXT_MESSAGE
  // Status reads are polled and fall back to 'disconnected', so they wait briefly.
  const state = await probeExecutionState(conversation, 3_000).catch(
    (error: unknown): SessionExecutionState => ({
      state:
        error instanceof OpenAbRpcError && error.code === -32601 ? 'unsupported' : 'disconnected',
    }),
  )

  return withSessionDesktops(state, conversation)
}

/**
 * Prompt admission must retain probe failures rather than treating them as runtime state.
 * It also keeps the default connect timeout: a computer's tunnel can be slow to open a
 * stream, and admission failing loses the turn (a scheduled one is not retried).
 */
export async function probeExecutionState(
  conversation: ExecutionStateConversation,
  connectTimeoutMs?: number,
): Promise<SessionExecutionState> {
  const attachment = liveAttachment(conversation)

  if (!conversation.teamId) return { state: 'disconnected' }
  // A freshly created Bot has a durable shell but no native Task session yet.
  // Only its first prompt creates that session; probing a placeholder session
  // reports a lost connection and prevents clients from sending that prompt.
  if (!attachment && conversation.messageCount === 0) return READY_FOR_NEXT_MESSAGE
  // A move clears the attachment; only the next prompt can create its replacement.
  // Keep probing legacy conversations with history: they may have an untracked session.
  if (!attachment && conversation.runtimeMigration) return READY_FOR_NEXT_MESSAGE
  let client: OpenAbAcpClient | undefined

  try {
    const { endpoint } = await resolveConversationChatRuntime(conversation.teamId, conversation, {
      purpose: 'control',
    })

    if (!endpoint || (attachment && !sameRuntimeUrl(endpoint.url, attachment.runtimeUrl)))
      return { state: 'disconnected' }
    // Admission can reuse an authenticated computer control socket. Always
    // request a fresh snapshot. Short status probes never wait for a cold dial.
    const shared =
      attachment &&
      endpoint.local &&
      (connectTimeoutMs === undefined
        ? controlRegistry.acquire(conversation.teamId, endpoint)
        : controlRegistry.connected(conversation.teamId, endpoint))
    let control: OpenAbAcpClient

    if (shared) {
      control = await shared
    } else {
      client = await OpenAbAcpClient.connect({
        ...endpoint,
        connectTimeoutMs,
        callTimeoutMs: 3_000,
      })
      await client.initialize()
      control = client
    }
    const state = parseSessionExecutionState(
      await control.getSessionExecutionState(
        attachment?.openabSessionId ?? 'sess_00000000-0000-0000-0000-000000000000',
        3_000,
      ),
    )

    if (attachment)
      rememberRuntimeState(
        conversation.teamId,
        attachment.openabSessionId,
        state,
        conversation.sessionId,
      )

    // A continuation parked on a lost output connection moves again only when
    // a prompt reattaches it (runClaudeCodePreviewPrompt). The runtime says
    // send:false; the clients wait for send:true before prompting; so nothing
    // ever reattached it. Say what the backend will do: accept the prompt.
    if (state.schemaVersion === 2 && state.phase === 'resume_disconnected' && state.actions)
      return { ...state, actions: { ...state.actions, send: true } }

    return state
  } finally {
    client?.close()
  }
}

/** Read the final visible answer for one exact execution without reattaching or prompting. */
export async function recoverSessionOutput(
  conversation: ExecutionStateConversation,
  execution: { sessionId: string; epoch: string; executionId: string },
): Promise<string | undefined> {
  const attachment = liveAttachment(conversation)

  if (!conversation.teamId || attachment?.openabSessionId !== execution.sessionId) return
  const { endpoint } = await resolveConversationChatRuntime(conversation.teamId, conversation, {
    purpose: 'control',
  })

  if (!endpoint || !sameRuntimeUrl(endpoint.url, attachment.runtimeUrl)) return
  const client = await OpenAbAcpClient.connect({
    ...endpoint,
    connectTimeoutMs: 3_000,
    callTimeoutMs: 3_000,
  })

  try {
    await client.initialize()
    const receipt = await client.getSessionOutputReceipt(
      execution.sessionId,
      execution.epoch,
      execution.executionId,
    )

    if (
      typeof receipt.text === 'string' &&
      receipt.text.length &&
      Buffer.byteLength(receipt.text) <= 256 * 1024
    )
      return receipt.text
  } finally {
    client.close()
  }
}

/** Send control over a separate connection; never depend on a backend stream lease. */
export async function cancelConversationRuntime(
  conversation: AgentConversation,
  stillCurrent?: () => Promise<boolean>,
): Promise<void> {
  const attachment = liveAttachment(conversation)

  if (!attachment || !conversation.teamId) throw new Error('Conversation has no runtime session')
  const { endpoint } = await resolveConversationChatRuntime(conversation.teamId, conversation, {
    purpose: 'control',
  })

  if (!endpoint || !sameRuntimeUrl(endpoint.url, attachment.runtimeUrl))
    throw new Error('Conversation runtime changed')
  const client = await OpenAbAcpClient.connect({
    ...endpoint,
    connectTimeoutMs: 3_000,
    callTimeoutMs: 3_000,
  })

  try {
    await client.initialize()
    if (stillCurrent && !(await stillCurrent())) return
    client.cancel(attachment.openabSessionId, true)
    // Round-trip after the notification confirms delivery, not completion.
    await client.getSessionExecutionState(attachment.openabSessionId)
  } finally {
    client.close()
  }
  // A cancelled turn has no one left to answer its cards, so nothing may stay
  // parked on them.
  await abandonPendingPreviewWaits({
    userId: conversation.userId,
    sessionId: conversation.sessionId,
    reason: 'turn_cancelled',
  }).catch(() => undefined)
}

export {
  placeOnConversationRuntime,
  putConversationSecret,
  steerConversationRuntime,
} from './runtime-session-placement'
