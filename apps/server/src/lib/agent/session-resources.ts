import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { agentConversations, getConversationBySessionId } from './db'
import { resolveConversationAccess } from './devices/conversation-computer'
import { resolveResource } from './session-resource-lookup'
import { unlinkSessionThread } from './session-thread-resources'

import type { AgentConversation } from './db'
import type { PullHealth } from './github-pull-health'
import type { ResolvedResource } from './session-resource-lookup'

export const sessionResourceInput = z.discriminatedUnion('provider', [
  z
    .object({
      provider: z.literal('github'),
      installationId: z.number().int().positive(),
      repository: z
        .string()
        .regex(/^[\w.-]+\/[\w.-]+$/)
        .max(200),
      number: z.number().int().positive(),
    })
    .strict(),
  z
    .object({
      provider: z.literal('gitlab'),
      bindingId: z.string().regex(/^[a-f\d]{24}$/i),
      /** The project's numeric id or its full path, e.g. `group/sub/project`. */
      project: z
        .string()
        .regex(/^(\d+|[\w.-]+(\/[\w.-]+)+)$/)
        .max(300),
      iid: z.number().int().positive(),
    })
    .strict(),
  z
    .object({
      provider: z.literal('linear'),
      workspaceId: z.string().regex(/^[a-f\d]{24}$/i),
      issueId: z.string().min(1).max(100),
    })
    .strict(),
])

export type SessionResource = {
  id: string
  key: string
  provider: 'github' | 'gitlab' | 'linear'
  integrationId: string
  resourceId: string
  title: string
  url: string
  state: string
  /** Linear workflow state type (backlog, unstarted, started, completed, canceled, triage). */
  stateType?: string
  repository?: string
  number?: number
  /** What blocks an open PR, kept current by GitHub webhooks; null or absent when nothing does. */
  health?: PullHealth | null
  /** An open pull request still marked as a draft. */
  draft?: boolean
  /** When a linked pull request was merged, as GitHub reports it. */
  mergedAt?: string
  /** A GitHub issue rather than a pull request; absent for pull requests. */
  kind?: 'issue'
  headCommit?: string
  providerUpdatedAt?: string
  watch?: {
    mode: 'notify' | 'wake' | 'off'
    revision: string
    digest: string
    changedAt?: string
    pending?: string
    lastSeen?: string
    paused?: 'access' | 'finished'
  }
  relatedTo?: string
  linkedAt: string
  /** When a read last checked the provider for changes webhooks may have missed. */
  checkedAt?: string
}
export type ResourceActor = { userId: string; teamId: string; sessionId: string }

export async function resourceConversation(actor: ResourceActor, manage = false) {
  const conversation = await getConversationBySessionId(actor.sessionId)

  if (
    !conversation ||
    conversation.teamId !== actor.teamId ||
    !(await getTeamMembership(actor.userId, actor.teamId)) ||
    !(await resolveConversationAccess(conversation, actor.userId))
  ) {
    throw new AppError(404, 'not_found', 'Conversation not found')
  }
  if (manage && (conversation.userId !== actor.userId || conversation.archivedAt)) {
    throw new AppError(403, 'forbidden', 'Only the conversation owner can change resource bindings')
  }

  return conversation
}

export async function bindSessionResource(
  actor: ResourceActor,
  input: z.infer<typeof sessionResourceInput>,
  expectedGithubPullId?: string,
  options?: { explicit?: boolean; kind?: 'issue' | 'pull' },
) {
  const conversation = await resourceConversation(actor, true)
  const resolved = await resolveResource(
    conversation,
    actor.userId,
    input,
    expectedGithubPullId ? { onlyPull: true } : options?.kind === 'issue' ? { kind: 'issue' } : {},
  )

  if (
    expectedGithubPullId &&
    (resolved.provider !== 'github' ||
      resolved.kind === 'issue' ||
      resolved.resourceId !== expectedGithubPullId)
  )
    throw new AppError(409, 'resource_changed', 'The pull request identity changed.')
  const key = `${resolved.provider}/${resolved.integrationId}/${resolved.resourceId}`

  if (!options?.explicit && conversation.dismissedResourceKeys?.includes(key))
    throw new AppError(
      409,
      'resource_dismissed',
      'The owner unlinked this item. Link it again from the task to restore it.',
    )
  const existing = conversation.linkedResources?.find((resource) => resource.key === key)

  // Linking again is how a caller asks for current state when no webhook reached us.
  if (existing) return writeFreshResource(actor.sessionId, existing, resolved)
  const resource: SessionResource = {
    ...resolved,
    key,
    id: randomUUID(),
    ...(conversation.workspace?.projectId && resolved.provider === 'github'
      ? {
          watch: {
            mode: 'notify' as const,
            revision: randomUUID(),
            digest: (await import('./projects/github-permissions')).observedRevision(resolved),
          },
        }
      : {}),
    linkedAt: new Date().toISOString(),
  }
  const result = await agentConversations().updateOne(
    {
      sessionId: actor.sessionId,
      teamId: actor.teamId,
      archivedAt: { $exists: false },
      'linkedResources.key': { $ne: key },
      ...(!options?.explicit ? { dismissedResourceKeys: { $ne: key } } : {}),
      $expr: { $lt: [{ $size: { $ifNull: ['$linkedResources', []] } }, 50] },
    },
    {
      $push: { linkedResources: resource },
      ...(options?.explicit ? { $pull: { dismissedResourceKeys: key } } : {}),
    },
  )

  if (!result.modifiedCount) {
    const current = await resourceConversation(actor, true)
    const duplicate = current.linkedResources?.find((entry) => entry.key === key)

    if (duplicate) return duplicate
    throw new AppError(409, 'resource_limit', 'A conversation can link at most 50 resources')
  }

  return resource
}

export async function unlinkSessionResource(actor: ResourceActor, id: string) {
  const current = await resourceConversation(actor, true)
  const item = current.linkedResources?.find((row) => row.id === id)

  await Promise.all([
    agentConversations().updateOne(
      { sessionId: actor.sessionId, teamId: actor.teamId },
      {
        $pull: { linkedResources: { id } },
        ...(item && current.workspace?.projectId
          ? { $addToSet: { dismissedResourceKeys: item.key } }
          : {}),
      },
    ),
    unlinkSessionThread(actor.sessionId, id),
  ])

  if (item)
    await agentConversations().updateOne(
      { sessionId: actor.sessionId, teamId: actor.teamId },
      { $unset: { 'linkedResources.$[child].relatedTo': '' } },
      { arrayFilters: [{ 'child.relatedTo': id }] },
    )

  return { ok: true }
}

/** The bind input that looks a stored resource up again. */
function lookupInput(resource: SessionResource): z.infer<typeof sessionResourceInput> {
  if (resource.provider === 'github')
    return {
      provider: 'github',
      installationId: Number(resource.integrationId),
      repository: resource.repository!,
      number: resource.number!,
    }
  if (resource.provider === 'gitlab')
    return {
      provider: 'gitlab',
      bindingId: resource.integrationId,
      project: resource.resourceId.split('/')[0]!,
      iid: resource.number!,
    }

  return { provider: 'linear', workspaceId: resource.integrationId, issueId: resource.resourceId }
}

export async function refreshSessionResource(
  conversation: AgentConversation,
  resource: SessionResource,
) {
  const fresh = await resolveResource(
    conversation,
    conversation.userId,
    lookupInput(resource),
    resource,
  )

  return writeFreshResource(conversation.sessionId, resource, fresh)
}

async function writeFreshResource(
  sessionId: string,
  resource: SessionResource,
  fresh: ResolvedResource,
): Promise<SessionResource> {
  if (fresh.resourceId !== resource.resourceId)
    throw new AppError(409, 'resource_changed', 'Resource identity changed')
  await agentConversations().updateOne(
    { sessionId, 'linkedResources.id': resource.id },
    {
      $set: {
        'linkedResources.$.title': fresh.title,
        'linkedResources.$.state': fresh.state,
        'linkedResources.$.url': fresh.url,
        ...(fresh.headCommit ? { 'linkedResources.$.headCommit': fresh.headCommit } : {}),
        ...(fresh.providerUpdatedAt
          ? { 'linkedResources.$.providerUpdatedAt': fresh.providerUpdatedAt }
          : {}),
        ...(fresh.stateType ? { 'linkedResources.$.stateType': fresh.stateType } : {}),
        ...('health' in fresh ? { 'linkedResources.$.health': fresh.health } : {}),
        ...('draft' in fresh ? { 'linkedResources.$.draft': fresh.draft } : {}),
        ...(fresh.mergedAt ? { 'linkedResources.$.mergedAt': fresh.mergedAt } : {}),
      },
    },
  )

  return { ...resource, ...fresh }
}
