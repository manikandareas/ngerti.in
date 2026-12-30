import { canReplyIn } from '../devices/conversation-computer'
import { readableConversationScope } from './access'
import { recordAgentEvent } from './events'
import { agentConversations, agentMessages, withTeamScope } from './shared'
import type {
  AgentConversation,
  AgentCredentialAccess,
  ConversationPreviewContext,
  AgentMessage,
} from './shared'

// Sticky content-filter model-fallback helpers live in a sibling file (this
// one is at the max-lines limit); re-exported so existing import paths hold.
export {
  buildModelFallbackMark,
  getConversationModelFallbackModelId,
  markConversationModelFallbackActive,
  pickModelFallbackModelId,
} from './conversations-model-fallback'

// Per-turn memory resolution read (Phase 2 chat-path swap): the stamp is a
// property of the conversation itself, independent of the viewing user, so
// this deliberately reads by sessionId alone (shared-conversation turns must
// resolve the owner's stamp, not re-derive one). Undefined = unstamped legacy
// doc OR the doc has not landed yet (brand-new conversation racing its own
// accepted-turn upsert) — both resolve to the global default downstream.
export async function getConversationMemoryProvider(
  sessionId: string,
): Promise<string | undefined> {
  const doc = await agentConversations().findOne(
    { sessionId },
    { projection: { _id: 0, memoryProvider: 1 } },
  )

  return doc?.memoryProvider
}

// Lazy write-once stamp for pre-stamp legacy conversations: the filter is the
// once-guard — a doc that already carries ANY stamp never matches, so a racing
// upsert/stamp pair can never re-route a session (SPI decision 4). Missing doc
// (accepted-turn upsert not landed yet) matches nothing; that upsert's
// $setOnInsert stamps the same resolved default itself.
export async function stampConversationMemoryProvider(
  sessionId: string,
  providerId: string,
): Promise<void> {
  await agentConversations().updateOne(
    { sessionId, memoryProvider: { $exists: false } },
    { $set: { memoryProvider: providerId } },
  )
}

export async function getConversation(
  sessionId: string,
  userId: string,
  teamId?: string,
): Promise<AgentConversation | null> {
  return await agentConversations().findOne(withTeamScope({ sessionId, userId }, teamId))
}

export async function getConversationBySessionId(
  sessionId: string,
): Promise<AgentConversation | null> {
  return await agentConversations().findOne({ sessionId })
}

export async function setConversationPreviewContext(
  sessionId: string,
  teamId: string,
  context: ConversationPreviewContext,
): Promise<void> {
  await agentConversations().updateOne(
    { sessionId, teamId },
    { $set: { claudeCodePreviewContext: context }, ...(context.activeWorkPromptId ? { $currentDate: { workUpdatedAt: true as const } } : {}) },
  )
}

export async function updateConversationCredentialAccess(
  sessionId: string,
  userId: string,
  teamId: string | undefined,
  credentialAccess: AgentCredentialAccess,
): Promise<AgentConversation | null> {
  const result = await agentConversations().findOneAndUpdate(
    withTeamScope({ sessionId, userId }, teamId),
    {
      $set: {
        credentialAccess,
        lastActiveAt: new Date(),
        ...(teamId ? { teamId } : {}),
      },
    },
    { returnDocument: 'after' },
  )

  if (result) {
    recordAgentEvent({
      conversationId: sessionId,
      event: 'credentials.updated',
      userId,
      data: { ...credentialAccess },
    })
  }

  return result
}

export async function getConversationMessages(
  sessionId: string,
  userId: string,
  options?: { tail?: number; beforeIndex?: number; maxBytes?: number },
): Promise<AgentMessage[]> {
  const filter: Record<string, unknown> = { sessionId, userId }

  if (options?.beforeIndex !== undefined) {
    filter.index = { $lt: options.beforeIndex }
  }
  if (options?.tail !== undefined) {
    // Last N of the (filtered) range: sort desc, limit, then restore order.
    const cursor = agentMessages().find(filter).sort({ index: -1 }).limit(options.tail)

    if (!options.maxBytes) return (await cursor.toArray()).reverse()

    const docs: AgentMessage[] = []
    let bytes = 0

    try {
      for await (const doc of cursor.batchSize(32)) {
        const size = Buffer.byteLength(JSON.stringify(doc))

        // Keep an indivisible newest message accessible even if it exceeds the budget.
        if (docs.length && bytes + size > options.maxBytes) break
        docs.push(doc)
        bytes += size
        if (bytes >= options.maxBytes) break
      }
    } finally {
      await cursor.close()
    }

    return docs.reverse()
  }

  return await agentMessages().find(filter).sort({ index: 1 }).toArray()
}

/** Set or clear (rating null) the viewer's feedback on a message. Message docs
 *  are keyed by the conversation owner's userId, not the voter's. */
export async function setMessageFeedback(args: {
  sessionId: string
  ownerUserId: string
  messageId: string
  rating: 'up' | 'down' | null
  comment?: string
  voterUserId: string
}): Promise<boolean> {
  const filter = {
    sessionId: args.sessionId,
    userId: args.ownerUserId,
    messageId: args.messageId,
  }
  // Field-level $set so the vote click and the later comment submit compose:
  // a rating-only write must not wipe a comment that already landed.
  const result = await agentMessages().updateOne(
    filter,
    args.rating === null
      ? { $unset: { feedback: '' } }
      : {
          $set: {
            'feedback.rating': args.rating,
            'feedback.userId': args.voterUserId,
            'feedback.updatedAt': new Date(),
            ...(args.comment ? { 'feedback.comment': args.comment } : {}),
          },
        },
  )

  if (result.matchedCount > 0) {
    await agentConversations().updateOne(
      { sessionId: args.sessionId, userId: args.ownerUserId },
      { $set: { transcriptUpdatedAt: new Date() } },
    )
  }

  return result.matchedCount > 0
}

/**
 * Conversation readable by the viewer in a verified team: shared with them, or
 * opened by link on a computer they may use. Only their own without a team.
 */
export async function getReadableConversation(
  sessionId: string,
  viewerUserId: string,
  teamId?: string,
): Promise<AgentConversation | null> {
  const scope = readableConversationScope({ sessionId }, viewerUserId, teamId)
  const shared = await agentConversations().findOne(scope)

  if (shared || !scope.teamId) return shared
  const other = await agentConversations().findOne({ sessionId, teamId: scope.teamId })

  return other && (await canReplyIn(other, viewerUserId)) ? other : null
}

/** The session's newest assistant message, read alone: a long transcript runs to hundreds of MB. */
export async function getLatestAssistantMessage(
  sessionId: string,
  userId: string,
): Promise<AgentMessage | null> {
  return await agentMessages().findOne(
    { sessionId, userId, role: 'assistant' },
    { sort: { index: -1 } },
  )
}

export async function getConversationWithMessages(
  sessionId: string,
  viewerUserId: string,
  teamId?: string,
  options?: { tail?: number; maxBytes?: number },
): Promise<{ conversation: AgentConversation; messages: AgentMessage[] } | null> {
  const conversation = await getReadableConversation(sessionId, viewerUserId, teamId)

  if (!conversation) return null
  // `tail: 0` asks for none; Mongo would read `limit(0)` as no limit.
  const messages =
    options?.tail === 0
      ? []
      : await getConversationMessages(sessionId, conversation.userId, {
          tail: options?.tail,
          maxBytes: options?.maxBytes,
        })

  return { conversation, messages }
}

export { upsertConversationShell } from './conversation-shell'
