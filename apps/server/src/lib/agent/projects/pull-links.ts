import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { bindSessionResource } from '../session-resources'
import type { PullBinding } from './pull-operations'
import type { GithubPull, PullTarget } from './pull-provider'
import type { AgentConversation } from '../db/shared'
import type { ProjectScope } from './host'

export const actor = (scope: ProjectScope, sessionId: string) => ({
  userId: scope.ownerId,
  teamId: scope.teamId,
  sessionId,
})
const keyOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const resourceKey = (target: PullTarget, number: number) => `${target.baseRepositoryId}/${number}`

type PullLink = ProjectScope & {
  _id: string
  sessionId: string
  resourceId: string
  binding: PullBinding
  target: PullTarget
  number: number
  installationId: number
  linkedAt: Date
}
export const links = () => db().collection<PullLink>('agent_project_pull_links')

export function linkedResource(
  task: AgentConversation,
  target: PullTarget,
  installationId: number,
  number: number,
) {
  return task.linkedResources?.find(
    (row) =>
      row.provider === 'github' &&
      row.kind !== 'issue' &&
      row.integrationId === String(installationId) &&
      row.resourceId === resourceKey(target, number),
  )
}

/** Existing linkedResources remains the authority for PR state, webhook delivery
 * and permissions. This private binding only associates it with the checkout. */
export async function linkPull(
  scope: ProjectScope,
  sessionId: string,
  binding: PullBinding,
  target: PullTarget,
  installationId: number,
  pull: GithubPull,
  explicit = false,
) {
  const resource = await bindSessionResource(
    actor(scope, sessionId),
    { provider: 'github', installationId, repository: target.baseRepository, number: pull.number },
    resourceKey(target, pull.number),
    { explicit },
  )
  const _id = keyOf([
    scope.teamId,
    scope.ownerId,
    sessionId,
    binding.workspaceId,
    binding.path,
    binding.selectedRepository,
    resource.id,
  ])

  await links().updateOne(
    { _id, ...scope, sessionId },
    {
      $setOnInsert: {
        _id,
        ...scope,
        sessionId,
        resourceId: resource.id,
        binding,
        target,
        number: pull.number,
        installationId,
        linkedAt: new Date(),
      },
    },
    { upsert: true },
  )

  return resource
}
