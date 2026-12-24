import { createHash } from 'node:crypto'

import { boundProviderConnectionId, executionSource } from '@/lib/agent/db/credential-source'
import { agentConversations } from '@/lib/agent/db/shared'
import { requireBoundProviderAccess } from '@/lib/agent/providers/access'
import { providerIdentity } from '@/lib/agent/providers/identity'
import { providerModelAllowed } from '@/lib/agent/providers/pi-models'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { checkManagedPlacement } from '@/lib/managed-ai/connection'

import { chatBlock } from './chat-eligibility'
import { requireRuntimeInstance } from './runtime-catalog'
import { storedPick } from './session-config-options'

import type { RuntimeInstance } from './runtime-instances'
import type { CredentialSource } from '@/lib/agent/db/credential-source'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { ProviderConnection } from '@/lib/agent/providers/types'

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
          : [local?.accountKey, Boolean(local?.apiKey), Boolean(local?.customProvider)],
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

function requirePrivatePlacement(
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
}

export function assertPlacement(
  instance: RuntimeInstance,
  selection: Selection,
  connection?: ProviderConnection,
) {
  requirePrivatePlacement(instance, selection, connection)
  const reason = chatBlock(
    instance,
    selection.privateChat ? 'private' : 'workspace',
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
  if (
    connection &&
    model &&
    model !== 'default' &&
    !providerModelAllowed(connection, model, instance.proxyModels)
  )
    throw new AppError(409, 'provider_model_denied', 'Choose an allowed model for this account.')

  return { binding: runtimeIdentity(instance, connection), connection, actors }
}

export type TurnSelection = Selection & { sessionId: string; parentSessionId?: string }

type BindingCheck = {
  runtimeId: string
  parentSessionId?: string
  binding: string
  source: CredentialSource
}

function checkInheritance(
  { runtimeId, parentSessionId, binding, source }: BindingCheck,
  ownConnection?: string,
) {
  if (
    parentSessionId &&
    !ownConnection &&
    source.runtimeId === runtimeId &&
    source.runtimeBinding &&
    source.runtimeBinding !== binding
  )
    throw bindingChanged()
}

function checkLatest(
  latest: AgentConversation | null,
  check: BindingCheck,
): asserts latest is AgentConversation {
  if (
    latest?.runtimeId !== check.runtimeId ||
    latest.runtimeOperation ||
    latest.parentSessionId !== check.parentSessionId ||
    (latest.runtimeBinding && latest.runtimeBinding !== check.binding)
  )
    throw bindingChanged()
}

async function confirmBinding(context: TurnSelection, check: BindingCheck) {
  const { sessionId, teamId, ownerId: userId, actorId, connectionId, privateChat } = context
  const { runtimeId, parentSessionId, binding, source } = check
  const scope = { sessionId, teamId, userId }
  const [latest, target] = await Promise.all([
    agentConversations().findOne(scope),
    requireRuntimeInstance(teamId, runtimeId, actorId),
  ])

  checkLatest(latest, check)
  const currentSource = await executionSource(latest)

  if (
    source.sessionId !== currentSource.sessionId ||
    (!privateChat && (latest.chiefPrivate || currentSource.chiefPrivate))
  )
    throw bindingChanged()
  checkInheritance({ ...check, source: currentSource }, latest.providerConnectionId)
  const effective = await boundProviderConnectionId(latest)
  const firstKey =
    context.newWorkspace && !latest.runtimeBinding && !parentSessionId && !effective
      ? connectionId
      : undefined

  if (!firstKey && effective !== connectionId) throw bindingChanged()
  if ((await authorizePlacement(target, context)).binding !== binding) throw bindingChanged()
  if (latest.runtimeBinding === binding && !firstKey) return
  await saveBinding(latest, check, firstKey)
}

async function saveBinding(
  latest: AgentConversation,
  { runtimeId, parentSessionId, binding }: BindingCheck,
  firstKey?: string,
) {
  const { sessionId, teamId, userId } = latest
  const updated = await agentConversations().updateOne(
    {
      sessionId,
      teamId,
      userId,
      runtimeId,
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
}

function conversationModel(existing: AgentConversation | null) {
  return storedPick(existing?.claudeCodePreview).model ?? existing?.initialSessionConfig?.model
}

/** Check before acceptance and again after claiming the turn, just before the native prompt. */
export async function prepareTurnBinding(
  instance: RuntimeInstance,
  selection: TurnSelection,
  existing: AgentConversation | null,
) {
  const { ownerId: userId, teamId, sessionId } = selection
  const parentSessionId = existing?.parentSessionId ?? selection.parentSessionId
  const source = await executionSource(existing ?? { sessionId, teamId, userId, parentSessionId })
  const privateChat = [selection.privateChat, existing?.chiefPrivate, source.chiefPrivate].some(
    Boolean,
  )
  const model = selection.model ?? conversationModel(existing)
  const context = { ...selection, privateChat, model }
  const { binding, actors, connection } = await authorizePlacement(instance, context)

  if (connection?.managed) checkManagedPlacement(connection, instance.id)

  if (existing?.runtimeBinding && existing.runtimeBinding !== binding) throw bindingChanged()
  const check = { runtimeId: instance.id, parentSessionId, binding, source }

  checkInheritance(check, existing?.providerConnectionId)

  return {
    actors,
    binding,
    proxyModels: instance.proxyModels,
    confirm: () => confirmBinding(context, check),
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
