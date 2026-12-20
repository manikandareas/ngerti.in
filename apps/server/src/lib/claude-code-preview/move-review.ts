import { createHash } from 'node:crypto'
import { agentTriggers } from '@/lib/agent/trigger-db'
import {
  boundProviderConnectionId,
  credentialHeirs,
  executionSource,
} from '@/lib/agent/db/credential-source'
import { authorizePlacement, bindingChanged, runtimeIdentity } from './runtime-binding'
import { requireRuntimeInstance } from './runtime-catalog'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeInstance } from './runtime-instances'

/** A runtime-only rule cannot approve a different account, computer or file scope. */
export function equivalentPlacement(
  chat: AgentConversation,
  current: RuntimeInstance,
  target: RuntimeInstance,
) {
  const a = current.local
  const b = target.local

  return Boolean(
    !chat.workspace &&
    !chat.parentSessionId &&
    !chat.providerConnectionId &&
    !chat.projectBot &&
    !chat.chiefPrivate &&
    !chat.avatar &&
    chat.runtimeId === current.id &&
    chat.runtimeBinding === runtimeIdentity(current) &&
    current.provider === target.provider &&
    a?.privateComputer &&
    b?.privateComputer &&
    a.ownerUserId === chat.userId &&
    b.ownerUserId === chat.userId &&
    a.deviceId &&
    a.deviceId === b.deviceId &&
    a.accountKey &&
    a.accountKey === b.accountKey &&
    a.signedIn &&
    b.signedIn &&
    !a.apiKey &&
    !b.apiKey &&
    !a.customProvider &&
    !b.customProvider,
  )
}

export async function reviewMove(
  chat: AgentConversation,
  target: RuntimeInstance,
  actorId: string,
) {
  if (!chat.teamId || chat.userId !== actorId) throw bindingChanged()
  const source = await executionSource(chat)
  const connectionId = await boundProviderConnectionId(chat)
  const { binding, connection } = await authorizePlacement(target, {
    ownerId: chat.userId,
    actorId,
    teamId: chat.teamId,
    connectionId,
    privateChat: !!(chat.chiefPrivate || source.chiefPrivate),
  })

  if (
    chat.parentSessionId &&
    !chat.providerConnectionId &&
    source.runtimeId === target.id &&
    source.runtimeBinding &&
    source.runtimeBinding !== binding
  )
    throw bindingChanged()
  const sameHost = chat.runtimeId === target.id
  const unchanged = sameHost && (!chat.runtimeBinding || chat.runtimeBinding === binding)
  const [routines, heirs] = await Promise.all([
    agentTriggers().countDocuments({
      teamId: chat.teamId,
      userId: chat.userId,
      enabled: true,
      targetSessionId: chat.sessionId,
    }),
    chat.avatar ? credentialHeirs(chat) : [chat.sessionId],
  ])
  const children = heirs.length - 1
  const revision = createHash('sha256')
    .update(
      JSON.stringify([
        chat.teamId,
        chat.userId,
        chat.sessionId,
        chat.settingsRevision,
        chat.parentSessionId,
        routines,
        heirs.toSorted(),
        chat.runtimeId,
        chat.runtimeBinding,
        chat.workspace,
        chat.messageCount,
        chat.participantIds,
        target.label,
        target.local?.privateComputer,
        binding,
        source.sessionId,
        source.runtimeId,
        source.runtimeBinding,
        connection?.label,
        target.local?.deviceLabel,
        target.local?.agentLabel,
      ]),
    )
    .digest('hex')

  return {
    binding,
    connectionId,
    revision,
    impact: {
      revision,
      from: chat.runtimeLabel,
      to: target.label,
      computer: target.local?.deviceLabel,
      unchanged,
      children,
      routines,
      billing: connection?.scope ?? (target.local?.apiKey ? 'api' : 'account'),
      account: connection?.label ?? target.local?.agentLabel,
    },
  }
}

export async function assertEquivalentMove(chat: AgentConversation, target: RuntimeInstance) {
  if (
    !chat.teamId ||
    !chat.runtimeId ||
    !equivalentPlacement(
      chat,
      await requireRuntimeInstance(chat.teamId, chat.runtimeId, chat.userId),
      target,
    )
  )
    throw bindingChanged()
}
