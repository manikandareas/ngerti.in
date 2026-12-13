import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { agentConversations } from '../db/shared'
import {
  bindSessionResource,
  resourceConversation,
  unlinkSessionResource,
} from '../session-resources'
import { resourceCredentialAllowed } from '../session-resource-lookup'
import { repositoryPath } from './contracts'
import { requireGitCheckout } from './git-read'
import { githubRepository, pullInstallations, readPullCheckout } from './pull-context'
import { projectGithubJson, pullToken } from './pull-provider'
import type { ProjectScope } from './host'
import { githubActor, observedRevision, githubCapabilities } from './github-permissions'

const repository = repositoryPath.optional()
const installationId = z.number().int().positive()
const resourceId = z.string().uuid()
const resourceNumber = z.number().int().positive().safe()

export const githubBrowseInput = z
  .object({ repository, installationId, remote: githubRepository, kind: z.enum(['pull', 'issue']) })
  .strict()
export const githubLinkInput = z
  .object({
    repository,
    installationId,
    remote: githubRepository,
    number: resourceNumber,
    kind: z.enum(['issue', 'pull']),
  })
  .strict()
export const githubSettingsInput = z
  .object({
    repository,
    resourceId,
    revision: z.string().uuid().nullable(),
    mode: z.enum(['notify', 'wake', 'off', 'unlink', 'seen']),
    relatedTo: z.string().uuid().nullable().optional(),
  })
  .strict()
export const githubItemInput = z.object({ repository, resourceId }).strict()

async function context(scope: ProjectScope, sessionId: string, path?: string) {
  const { checkout } = await requireGitCheckout(scope, sessionId, path)
  const task = await resourceConversation(githubActor(scope, sessionId), true)
  const local = await readPullCheckout(scope, checkout)
  const remotes = [
    ...new Set(
      local.remotes
        .flatMap((row) => [row.fetch, row.push])
        .filter((name): name is string => Boolean(name)),
    ),
  ]

  return { task, checkout, remotes }
}
export async function githubLinks(scope: ProjectScope, sessionId: string, path?: string) {
  const { task, remotes } = await context(scope, sessionId, path)
  const installations = await pullInstallations(task)
  const visible = (
    await Promise.all(
      (task.linkedResources ?? []).map(async (resource) => {
        if (
          resource.provider === 'github' &&
          !remotes.some((name) => name.toLowerCase() === resource.repository?.toLowerCase())
        )
          return null
        if (!(await resourceCredentialAllowed(task, resource))) return null
        const { key: _key, resourceId: _providerId, checkedAt: _checkedAt, ...info } = resource

        return info
      }),
    )
  ).filter(Boolean)

  return { installations, remotes, resources: visible }
}
function requireRemote(remotes: string[], remote: string) {
  if (!remotes.some((name) => name.toLowerCase() === remote.toLowerCase()))
    throw new AppError(
      409,
      'project_pr_remote_changed',
      'Choose an item in a GitHub repository of this checkout.',
    )
}
export async function requireLinkedGithub(
  scope: ProjectScope,
  sessionId: string,
  input: z.infer<typeof githubItemInput>,
) {
  const { task, checkout, remotes } = await context(scope, sessionId, input.repository)
  const resource = task.linkedResources?.find(
    (item) => item.id === input.resourceId && item.provider === 'github',
  )

  if (!resource?.number || !resource.repository)
    throw new AppError(409, 'resource_changed', 'This item is no longer linked to the task.')
  const remote = githubRepository.parse(resource.repository)

  requireRemote(remotes, remote)
  const id = Number(resource.integrationId)
  const token = await pullToken(task, id)
  const capabilities = await githubCapabilities(id)

  return { token, capabilities, resource, checkout, remote, number: resource.number, task }
}
const entry = z.object({
  number: resourceNumber,
  title: z.string(),
  state: z.string(),
  pull_request: z.unknown().optional(),
  head: z.object({ sha: z.string() }).optional(),
})

export async function browseGithub(
  scope: ProjectScope,
  sessionId: string,
  input: z.infer<typeof githubBrowseInput>,
) {
  const { task, remotes } = await context(scope, sessionId, input.repository)

  requireRemote(remotes, input.remote)
  const token = await pullToken(task, input.installationId)
  const capabilities = await githubCapabilities(input.installationId)
  const issue = input.kind === 'issue'

  if (issue ? !capabilities.issues : !capabilities.pulls)
    throw new AppError(
      403,
      'project_github_permission',
      'The selected installation cannot read these items.',
    )
  const items = await projectGithubJson(
    token,
    '/repos/' + input.remote + '/' + (issue ? 'issues' : 'pulls') + '?state=open&per_page=60',
    z.array(entry),
  )

  return {
    capabilities,
    truncated: items?.length === 60,
    items: (items ?? [])
      .filter((row) => !issue || !row.pull_request)
      .map((row) => ({
        number: row.number,
        title: row.title.slice(0, 300),
        state: row.state,
        head: row.head?.sha,
        kind: input.kind,
        url:
          'https://github.com/' +
          input.remote +
          '/' +
          (issue ? 'issues' : 'pull') +
          '/' +
          String(row.number),
      })),
  }
}
export async function linkGithub(
  scope: ProjectScope,
  sessionId: string,
  input: z.infer<typeof githubLinkInput>,
) {
  const { task, remotes } = await context(scope, sessionId, input.repository)

  requireRemote(remotes, input.remote)
  const token = await pullToken(task, input.installationId)
  const repo = await projectGithubJson(
    token,
    '/repos/' + input.remote,
    z.object({ id: resourceNumber, full_name: githubRepository }),
  )

  if (!repo || repo.full_name.toLowerCase() !== input.remote.toLowerCase())
    throw new AppError(409, 'resource_changed', 'This repository is no longer available.')
  const resource = await bindSessionResource(
    githubActor(scope, sessionId),
    {
      provider: 'github',
      installationId: input.installationId,
      repository: input.remote,
      number: input.number,
    },
    input.kind === 'pull' ? String(repo.id) + '/' + String(input.number) : undefined,
    { explicit: true, kind: input.kind },
  )

  return { id: resource.id }
}
export async function configureGithub(
  scope: ProjectScope,
  sessionId: string,
  input: z.infer<typeof githubSettingsInput>,
) {
  const actor = githubActor(scope, sessionId)
  const task = await resourceConversation(actor, true)
  const resource = task.linkedResources?.find((row) => row.id === input.resourceId)

  if (!resource) throw new AppError(409, 'resource_changed', 'The linked item changed.')
  if (input.mode === 'unlink') return unlinkSessionResource(actor, input.resourceId)
  const { resource: current } = await requireLinkedGithub(scope, sessionId, input)

  if ((current.watch?.revision ?? null) !== input.revision)
    throw new AppError(409, 'resource_changed', 'Refresh the linked item before continuing.')
  const relatedTo =
    input.relatedTo === undefined ? resource.relatedTo : (input.relatedTo ?? undefined)
  const ancestors: {
    linkedResources: { $elemMatch: { id: string; relatedTo: string | { $exists: false } } }
  }[] = []

  if (relatedTo) {
    const parent = task.linkedResources?.find((row) => row.id === relatedTo)

    if (
      !parent ||
      parent.kind === 'issue' ||
      parent.provider !== 'github' ||
      parent.repository !== resource.repository ||
      !(await resourceCredentialAllowed(task, parent))
    )
      throw new AppError(
        409,
        'resource_changed',
        'Choose a linked pull request from this repository.',
      )
    const seen = new Set([resource.id])
    let id: string | undefined = relatedTo

    while (id) {
      if (seen.has(id)) throw new AppError(409, 'resource_cycle', 'A stack cannot contain a loop.')
      seen.add(id)
      const next: string | undefined = task.linkedResources?.find((row) => row.id === id)?.relatedTo

      ancestors.push({
        linkedResources: { $elemMatch: { id, relatedTo: next ?? { $exists: false } } },
      })
      id = next
    }
  }
  const revision = randomUUID()
  const watch =
    input.mode === current.watch?.mode
      ? { ...current.watch, revision }
      : input.mode === 'seen' && current.watch
        ? { ...current.watch, revision, lastSeen: current.watch.digest }
        : {
            mode: input.mode === 'seen' ? ('off' as const) : input.mode,
            revision,
            digest: observedRevision(current),
            lastSeen: observedRevision(current),
          }
  const updated = await agentConversations().updateOne(
    {
      sessionId,
      userId: scope.ownerId,
      teamId: scope.teamId,
      linkedResources: {
        $elemMatch: { id: resource.id, 'watch.revision': input.revision ?? { $exists: false } },
      },
      ...(ancestors.length ? { $and: ancestors } : {}),
    },
    {
      $set: {
        'linkedResources.$[item].watch': watch,
        ...(relatedTo ? { 'linkedResources.$[item].relatedTo': relatedTo } : {}),
      },
      ...(!relatedTo ? { $unset: { 'linkedResources.$[item].relatedTo': '' } } : {}),
    },
    { arrayFilters: [{ 'item.id': resource.id }] },
  )

  if (!updated.matchedCount) throw new AppError(409, 'resource_changed', 'The linked item changed.')

  return { ok: true }
}

export { githubActor, observedRevision, githubCapabilities } from './github-permissions'
