import { createHash } from 'node:crypto'

import { boundProviderConnectionId, executionSource } from '@/lib/agent/db/credential-source'
import { agentConversations } from '@/lib/agent/db/shared'
import { requireBoundProviderAccess } from '@/lib/agent/providers/access'
import { providerIdentity } from '@/lib/agent/providers/identity'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { storedPick } from './session-config-options'
import { chatBlock } from './chat-eligibility'
import { requireRuntimeInstance } from './runtime-catalog'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { ProviderConnection } from '@/lib/agent/providers/types'
import type { RuntimeInstance } from './runtime-instances'

export const bindingChanged = () =>
  new AppError(
    409,
    'runtime_changed',
    'The account or computer changed. Review the selection before continuing.',
  )

export function runtimeIdentity(instance: RuntimeInstance, connection?: ProviderConnection) {
  const { local } = instance

  // A proxy session never uses the unrelated CLI credentials present on the same computer.
  return createHash('sha256')
    .update(
      JSON.stringify([
        instance.id,
        instance.kind,
        instance.provider,
        instance.computerId,
        local?.ownerUserId,
        local?.deviceId,
        local?.privateComputer,
        local?.instanceId,
        connection
          ? providerIdentity(connection)
          : [local?.accountKey, !!local?.apiKey, !!local?.customProvider],
      ]),
    )
    .digest('hex')
}

type Selection = {
  ownerId: string
  actorId: string
  teamId: string
  connectionId?: string
  privateChat?: boolean
  newWorkspace?: boolean
  waking?: boolean
  participants?: string[]
  model?: string
}

export function assertPlacement(
  instance: RuntimeInstance,
  selection: Selection,
  connection?: ProviderConnection,
) {
  const { ownerId, actorId, privateChat, participants } = selection
  const foreign = actorId !== ownerId || participants?.some((id) => id !== ownerId)

  if (foreign && (privateChat || connection?.scope !== 'org' || instance.local?.privateComputer))
    throw new AppError(
      403,
      'team_source_required',
      'This Bot needs a shared computer and a team connection for this request.',
    )
  if (
    instance.local &&
    !connection &&
    (!instance.local.privateComputer || instance.local.ownerUserId !== ownerId)
  )
    throw new AppError(
      409,
      'private_computer_required',
      'Reconnect this account on a private computer.',
    )
  const reason = chatBlock(
    instance,
    privateChat ? 'private' : 'workspace',
    connection && { connection, canUse: true },
  )

  if (reason && !(reason === 'offline' && selection.waking))
    throw new AppError(
      409,
      reason === 'offline' ? 'runtime_offline' : reason,
      reason === 'private_computer_required'
        ? 'Choose a private computer for this chat.'
        : 'Reconnect the selected account or choose an available computer.',
    )
}

export async function authorizePlacement(instance: RuntimeInstance, selection: Selection) {
  const { teamId, ownerId, actorId, connectionId, model } = selection
  const actors = [...new Set([ownerId, actorId, ...(selection.participants ?? [])])]
  const connection = connectionId
    ? (await requireBoundProviderAccess(actorId, teamId, connectionId)).connection
    : undefined

  assertPlacement(instance, selection, connection)
  await Promise.all(
    actors.map(async (id) => {
      if (connectionId) {
        if (id !== actorId) await requireBoundProviderAccess(id, teamId, connectionId)
      } else if (!(await getTeamMembership(id, teamId))) throw bindingChanged()
      if (id !== actorId && instance.local) await requireRuntimeInstance(teamId, instance.id, id)
    }),
  )
  if (connection && model && model !== 'default' && connection.limits?.allowedModels?.length) {
    const { museModelChoices, piModelChoices } = await import('./runtime-models')
    const allowed = connection.limits.allowedModels
    const offered =
      connection.provider === 'muse-code'
        ? museModelChoices({ models: [] }, allowed)
        : piModelChoices({ models: [] }, connection.provider, allowed)

    if (!offered.models.some((item) => item.id === model))
      throw new AppError(409, 'provider_model_denied', 'Choose an allowed model for this account.')
  }

  return { binding: runtimeIdentity(instance, connection), connection, actors }
}

export type TurnSelection = Selection & { sessionId: string; parentSessionId?: string }

/** Check before acceptance and again after claiming the turn, just before the native prompt. */
export async function prepareTurnBinding(
  instance: RuntimeInstance,
  selection: TurnSelection,
  existing: AgentConversation | null,
) {
  const { ownerId: userId, teamId, actorId, connectionId, sessionId } = selection
  const parentSessionId = existing?.parentSessionId ?? selection.parentSessionId
  const source = await executionSource(existing ?? { sessionId, teamId, userId, parentSessionId })
  const privateChat = !!(selection.privateChat || existing?.chiefPrivate || source.chiefPrivate)
  const model =
    selection.model ??
    storedPick(existing?.claudeCodePreview).model ??
    existing?.initialSessionConfig?.model
  const context = { ...selection, privateChat, model }
  const { binding, actors } = await authorizePlacement(instance, context)

  if (existing?.runtimeBinding && existing.runtimeBinding !== binding) throw bindingChanged()
  if (
    parentSessionId &&
    !existing?.providerConnectionId &&
    source.runtimeId === instance.id &&
    source.runtimeBinding &&
    source.runtimeBinding !== binding
  )
    throw bindingChanged()

  return {
    actors,
    binding,
    async confirm() {
      const scope = { sessionId, teamId, userId }
      const [latest, target] = await Promise.all([
        agentConversations().findOne(scope),
        requireRuntimeInstance(teamId, instance.id, actorId),
      ])

      if (
        !latest ||
        latest.runtimeId !== instance.id ||
        latest.runtimeOperation ||
        latest.parentSessionId !== parentSessionId ||
        (latest.runtimeBinding && latest.runtimeBinding !== binding)
      )
        throw bindingChanged()
      const currentSource = await executionSource(latest)

      if (
        source.sessionId !== currentSource.sessionId ||
        (!privateChat && (latest.chiefPrivate || currentSource.chiefPrivate))
      )
        throw bindingChanged()
      if (
        parentSessionId &&
        !latest.providerConnectionId &&
        currentSource.runtimeId === instance.id &&
        currentSource.runtimeBinding &&
        currentSource.runtimeBinding !== binding
      )
        throw bindingChanged()
      const effective = await boundProviderConnectionId(latest)
      const firstKey =
        selection.newWorkspace &&
        !latest.runtimeBinding &&
        !parentSessionId &&
        !effective &&
        connectionId

      if (!firstKey && effective !== connectionId) throw bindingChanged()
      if ((await authorizePlacement(target, context)).binding !== binding) throw bindingChanged()
      if (latest.runtimeBinding === binding && !firstKey) return
      const updated = await agentConversations().updateOne(
        {
          ...scope,
          runtimeId: instance.id,
          runtimeOperation: { $exists: false },
          parentSessionId: parentSessionId ?? { $exists: false },
          providerConnectionId: latest.providerConnectionId ?? { $exists: false },
          runtimeBinding: latest.runtimeBinding ?? { $exists: false },
        },
        {
          $set: {
            runtimeBinding: binding,
            ...(firstKey ? { providerConnectionId: firstKey } : {}),
          },
        },
      )

      if (!updated.matchedCount) throw bindingChanged()
    },
  }
}

/** Read the last known account and live grants without starting the computer. */
export async function authorizeWake(
  task: AgentConversation,
  actorId: string,
  participants?: string[],
  privateChat?: boolean,
) {
  if (!task.teamId || !task.runtimeId || task.archivedAt || task.runtimeOperation)
    throw bindingChanged()
  const target = await requireRuntimeInstance(task.teamId, task.runtimeId, actorId)
  const connectionId = await boundProviderConnectionId(task)

  return await prepareTurnBinding(
    target,
    {
      actorId,
      ownerId: task.userId,
      teamId: task.teamId,
      sessionId: task.sessionId,
      participants,
      privateChat,
      connectionId,
      waking: true,
    },
    task,
  )
}
