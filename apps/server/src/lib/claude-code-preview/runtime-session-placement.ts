import { liveAttachment } from '@/lib/agent/db/shared'
import { sameRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { attributionHeader } from '@/lib/agent/message-metadata'
import { recordSteerSender, takeSteerSender } from '@/lib/agent/steer-senders'
import { AppError } from '@/lib/errors'
import { resolveConversationChatRuntime } from './conversation-chat-route'
import { controlRegistry } from './agent-chat-registry'
import { materializeRuntimeAttachments, runtimeAttachments } from './runtime-attachments'
import { steerNotInjected, steerRejected } from './steer-refusal'
import { steeringText } from './steering-receipt'
import type { RuntimeAttachment } from './runtime-attachments'
import type { CliTokenPrincipal } from '@/lib/identity/cli-tokens'
import type { AgentConversation } from '@/lib/agent/db'
import type { MessageMetadata } from '@/lib/agent/message-metadata'

/**
 * Writes a secret the user typed into a file on the conversation's runtime and
 * returns its path. It rides the attachment program as an inline data URL, so
 * the value never lands in the transcript, the database or object storage.
 */
/** Puts files on the conversation's live runtime and returns their local paths. */
export async function placeOnConversationRuntime(
  conversation: AgentConversation,
  files: RuntimeAttachment[],
  userId: string,
  secret = false,
): Promise<string[]> {
  const attachment = liveAttachment(conversation)

  if (!attachment || !conversation.teamId)
    throw new AppError(409, 'runtime_unavailable', 'This conversation has no running agent')
  const { endpoint } = await resolveConversationChatRuntime(conversation.teamId, conversation, {
    purpose: 'control',
    userId,
  })

  if (!endpoint || !sameRuntimeUrl(endpoint.url, attachment.runtimeUrl))
    throw new AppError(409, 'runtime_unavailable', 'Conversation runtime changed')
  const placed = await materializeRuntimeAttachments(
    conversation.teamId,
    conversation.userId,
    endpoint,
    files,
    secret,
  )

  return placed.map((file) => {
    // file:///C:/x on a Windows computer, file:///tmp/x elsewhere.
    const path = decodeURIComponent(new URL(file.uri).pathname)

    return /^\/[A-Za-z]:\//u.test(path) ? path.slice(1) : path
  })
}

export async function putConversationSecret(
  conversation: AgentConversation,
  secret: { name: string; value: string; userId: string },
): Promise<string> {
  const bytes = Buffer.from(secret.value, 'utf8')
  const [path] = await placeOnConversationRuntime(
    conversation,
    [
      {
        name: secret.name,
        url: `data:application/octet-stream;base64,${bytes.toString('base64')}`,
        size: bytes.length,
      },
    ],
    secret.userId,
    true,
  )

  return path!
}

/**
 * Deliver to the existing native turn. No queue, resume, or prompt fallback.
 * Returns the text the runtime received, which is also the steering receipt.
 */
export async function steerConversationRuntime(
  conversation: AgentConversation,
  steer: {
    text: string
    groupId?: string
    userId: string
    deviceId?: string
    cliToken?: CliTokenPrincipal
    /** Who the steer is from, when not `userId` typing it (a channel's notice). */
    metadata?: MessageMetadata
  },
  messageId: string,
): Promise<string> {
  const attachment = liveAttachment(conversation)

  if (!attachment || !conversation.teamId) throw new Error('Conversation has no runtime session')
  // Steering carries the sender's input, so it is resolved as theirs.
  const { endpoint } = await resolveConversationChatRuntime(conversation.teamId, conversation, {
    purpose: 'control',
    userId: steer.userId,
  })

  if (!endpoint || !sameRuntimeUrl(endpoint.url, attachment.runtimeUrl))
    throw new Error('Conversation runtime changed')
  // Same delivery as a normal turn: files land on the runtime as local paths.
  const files = steer.groupId
    ? await runtimeAttachments([{ type: 'transfer-upload', groupId: steer.groupId }], {
        teamId: conversation.teamId,
        userId: steer.userId,
        sessionId: conversation.sessionId,
      })
    : []
  const attachments = await materializeRuntimeAttachments(
    conversation.teamId,
    conversation.userId,
    endpoint,
    files,
  )
  const text = steeringText(
    steer.text,
    files.map((file) => file.name),
  )
  // The same attribution a prompt carries: without it the agent cannot tell
  // a mid-turn instruction or approval from its sender's from anyone else's.
  // The receipt comes back with only id and text, so it is put on record too.
  const metadata =
    steer.metadata ??
    (await createMessageMetadata(steer.userId, 'ngertiin', steer.deviceId, steer.cliToken))
  // Resolve grants on every send, then reuse the initialized control transport
  // for this team and runtime. The prompt transport has no operator authority.
  const client = await controlRegistry.acquire(conversation.teamId, endpoint)

  await recordSteerSender(conversation.sessionId, messageId, metadata)
  try {
    const result = await client.steerSession(
      attachment.openabSessionId,
      text,
      messageId,
      attachments,
      attributionHeader(messageId, metadata),
    )

    const refused = steerNotInjected(result)

    if (refused) throw refused

    return text
  } catch (error) {
    // A refused steer has no receipt to read its sender back.
    await takeSteerSender(conversation.sessionId, messageId)
    throw steerRejected(error)
  }
}
