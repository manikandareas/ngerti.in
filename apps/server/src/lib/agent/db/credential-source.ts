import { AppError } from '@/lib/errors'
import { agentConversations, withTeamScope } from './shared'

import type { AgentConversation } from './shared'

type Link = Pick<AgentConversation, 'sessionId' | 'userId' | 'teamId' | 'parentSessionId'>
export type CredentialSource = Link &
  Pick<
    AgentConversation,
    | 'credentialAccess'
    | 'metadata'
    | 'providerConnectionId'
    | 'projectBot'
    | 'chiefPrivate'
    | 'runtimeId'
    | 'runtimeBinding'
  >

const projection = {
  sessionId: 1,
  userId: 1,
  teamId: 1,
  parentSessionId: 1,
  credentialAccess: 1,
  providerConnectionId: 1,
  projectBot: 1,
  chiefPrivate: 1,
  runtimeId: 1,
  runtimeBinding: 1,
  'metadata.source': 1,
}

/**
 * The conversation whose credentials and computers `conversation` uses: a Task
 * under a Bot uses its topmost ancestor's selection and has none of its own.
 * Only the same owner's ancestors count, so a parent that is gone or someone
 * else's ends the chain there.
 */
export async function credentialSource<T extends Link>(
  conversation: T,
): Promise<T | CredentialSource> {
  const seen = new Set([conversation.sessionId])
  let source: T | CredentialSource = conversation

  while (source.parentSessionId && !seen.has(source.parentSessionId)) {
    const parent: CredentialSource | null = await agentConversations().findOne(
      {
        ...withTeamScope(
          { sessionId: source.parentSessionId, userId: source.userId },
          source.teamId,
        ),
        kind: { $ne: 'channel' },
      },
      { projection },
    )

    if (!parent) break
    seen.add(parent.sessionId)
    source = parent
  }

  return source
}

/** As `credentialSource`, from a session id; null when there is no such conversation. */
export async function credentialSourceOf(sessionId: string): Promise<CredentialSource | null> {
  const conversation = await agentConversations().findOne({ sessionId }, { projection })

  return conversation && credentialSource(conversation)
}

/**
 * The ProviderConnection a conversation's turns run on: its own binding, else
 * the one its Bot (topmost same-owner ancestor) is bound to.
 */
export async function boundProviderConnectionId(
  conversation: Link & Pick<AgentConversation, 'providerConnectionId' | 'projectBot'>,
): Promise<string | undefined> {
  return selectedProviderConnectionId(conversation, await executionSource(conversation))
}

/** Detail reads already resolved the parent. Never persist its binding on the child. */
export function selectedProviderConnectionId(
  conversation: Pick<AgentConversation, 'providerConnectionId' | 'projectBot'>,
  parent: CredentialSource,
) {
  return (
    conversation.providerConnectionId ??
    conversation.projectBot?.providerConnectionId ??
    parent.providerConnectionId ??
    parent.projectBot?.providerConnectionId
  )
}

/** Display can tolerate a broken chain. Execution may never turn it into a new account. */
export async function executionSource<T extends CredentialSource>(conversation: T) {
  const source = conversation.parentSessionId ? await credentialSource(conversation) : conversation

  if (
    source.parentSessionId ||
    source.teamId !== conversation.teamId ||
    source.userId !== conversation.userId
  )
    throw new AppError(
      409,
      'parent_unavailable',
      'Restore the original Bot or choose a new parent before running this task.',
    )

  return source
}

/** Every conversation that uses `source`'s selection: itself and the Tasks below it. */
export async function credentialHeirs(source: Link): Promise<string[]> {
  const heirs = [source.sessionId]

  for (let level = [source.sessionId]; level.length;) {
    const below = await agentConversations()
      .find(
        {
          ...withTeamScope({ userId: source.userId }, source.teamId),
          parentSessionId: { $in: level },
          sessionId: { $nin: heirs },
        },
        { projection: { sessionId: 1 } },
      )
      .toArray()

    level = below.map((conversation) => conversation.sessionId)
    heirs.push(...level)
  }

  return heirs
}
