import { createHash } from 'node:crypto'
import { z } from 'zod'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { bindSessionResource, resourceConversation } from '../session-resources'
import { acquireCheckoutLease } from './checkout-leases'
import { assertSharedCheckoutIdle } from './checkout-mutation'
import { githubCapabilities } from './github-links'
import { requireGitCheckout } from './git-read'
import { readPullCheckout, pullInstallations } from './pull-context'
import { assertNoProjectTerminals } from './terminal-activity'
import { organizeProjectTask } from './task-organization'
import {
  assertExpectedTarget,
  isMerged,
  pullReviewDetails,
  pullSettleInput,
  pullToken,
  pullView,
  readBranch,
  readExactPull,
  readPulls,
  resolvePullTarget,
} from './pull-provider'
import {
  assertSamePullOperation,
  dispatchPullOperation,
  getPullOperation,
  listPullOperations,
  markPullLinked,
  preparePullOperation,
  pullBinding,
  reconcilePullOperation,
  samePullBinding,
} from './pull-operations'
import type { PullBinding } from './pull-operations'
import type { GithubPull, PullCreate, PullNumber, PullSelection, PullTarget } from './pull-provider'
import type { AgentConversation } from '../db/shared'
import type { ProjectScope } from './host'

export const reconcilePullInput = z.object({ operationId: z.string().uuid() }).strict()
const actor = (scope: ProjectScope, sessionId: string) => ({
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
const links = () => db().collection<PullLink>('agent_project_pull_links')

function linkedResource(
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

export async function projectPullContext(
  scope: ProjectScope,
  sessionId: string,
  repository?: string,
) {
  const { checkout, task } = await requireGitCheckout(scope, sessionId, repository)
  const [local, installations, operations] = await Promise.all([
    readPullCheckout(scope, checkout),
    pullInstallations(task),
    listPullOperations(scope, sessionId, pullBinding(checkout)),
  ])

  return { ...local, installations, operations }
}
export async function verifiedCheckout(
  scope: ProjectScope,
  sessionId: string,
  input: PullSelection,
  manage = false,
) {
  const { checkout } = await requireGitCheckout(scope, sessionId, input.repository)
  const task = await resourceConversation(actor(scope, sessionId), manage)
  const token = await pullToken(task, input.installationId)
  const resolved = await resolvePullTarget(await readPullCheckout(scope, checkout), input, token)

  return { checkout, task, token, ...resolved }
}
export async function lookupProjectPulls(
  scope: ProjectScope,
  sessionId: string,
  input: PullSelection,
) {
  const { task, token, target, defaultBranch, remoteHead, pushed, baseWritable, dirty } =
    await verifiedCheckout(scope, sessionId, input)
  const [{ pulls, truncated }, permissions] = await Promise.all([
    readPulls(token, target),
    githubCapabilities(input.installationId).catch(() => null),
  ])

  return {
    target,
    defaultBranch,
    remoteHead,
    pushed,
    baseWritable: baseWritable && permissions?.review === true,
    dirty,
    truncated,
    pulls: pulls.map((pull) => ({
      ...pullView(pull, target),
      linkedResourceId: linkedResource(task, target, input.installationId, pull.number)?.id,
    })),
  }
}

/** Existing linkedResources remains the authority for PR state, webhook delivery
 * and permissions. This private binding only associates it with the checkout. */
async function linkPull(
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
export async function linkProjectPull(scope: ProjectScope, sessionId: string, input: PullNumber) {
  const { checkout, token, target } = await verifiedCheckout(scope, sessionId, input, true)

  assertExpectedTarget(target, input.expected)
  const pull = await readExactPull(token, target, input.number)

  return {
    resource: await linkPull(
      scope,
      sessionId,
      pullBinding(checkout),
      target,
      input.installationId,
      pull,
      true,
    ),
    pull: pullView(pull, target),
  }
}
export async function inspectProjectPull(
  scope: ProjectScope,
  sessionId: string,
  input: PullNumber,
) {
  const { task, token, target } = await verifiedCheckout(scope, sessionId, input)

  assertExpectedTarget(target, input.expected)
  const pull = await readExactPull(token, target, input.number)

  return {
    ...pullView(pull, target),
    linkedResourceId: linkedResource(task, target, input.installationId, pull.number)?.id,
    ...(await pullReviewDetails(token, target, pull)),
  }
}

async function completePull(
  scope: ProjectScope,
  sessionId: string,
  result: Awaited<ReturnType<typeof reconcilePullOperation>>,
) {
  const { row, pull } = result
  // A confirmed provider receipt survives a failure to link (permission loss,
  // resource limit, backend restart). Reconcile never submits again.
  let resource: Awaited<ReturnType<typeof linkPull>> | undefined

  try {
    const linked = await linkPull(
      scope,
      sessionId,
      row.binding,
      row.target,
      row.installationId,
      pull,
    )

    await markPullLinked(scope, sessionId, row.operationId, linked.id)
    resource = linked
  } catch {
    /* The confirmed remote effect remains observable and retryable. */
  }

  return {
    operationId: row.operationId,
    confirmation: row.confirmation,
    headChanged: pull.head.sha !== row.target.commit,
    pull: pullView(pull, row.target),
    resource,
    linkPending: !resource,
  }
}
export async function reconcileProjectPull(
  scope: ProjectScope,
  sessionId: string,
  operationId: string,
) {
  const row = await getPullOperation(scope, sessionId, operationId)

  if (!row)
    throw new AppError(404, 'project_pr_operation_missing', 'Pull request operation not found.')
  const task = await resourceConversation(actor(scope, sessionId), true)
  const token = await pullToken(task, row.installationId)

  return completePull(scope, sessionId, await reconcilePullOperation(row, token))
}

export async function createProjectPull(scope: ProjectScope, sessionId: string, input: PullCreate) {
  const previous = await getPullOperation(scope, sessionId, input.operationId)

  if (previous) {
    assertSamePullOperation(previous, input)
    if (previous.state !== 'pending')
      return reconcileProjectPull(scope, sessionId, input.operationId)
  }
  const { checkout } = await requireGitCheckout(scope, sessionId, input.repository)
  const lease = await acquireCheckoutLease(scope, checkout, 'mutation', input.operationId)

  try {
    await assertSharedCheckoutIdle(checkout)
    await assertNoProjectTerminals(checkout)
    const task = await resourceConversation(actor(scope, sessionId), true)
    const token = await pullToken(task, input.installationId)
    const resolved = await resolvePullTarget(await readPullCheckout(scope, checkout), input, token)

    assertExpectedTarget(resolved.target, input.expected)
    const row = await preparePullOperation(
      scope,
      sessionId,
      pullBinding(checkout),
      resolved.target,
      input,
    )
    const result = await dispatchPullOperation(row, input, token, async () => {
      // Recheck all admission and branch/remote facts at the actual write seam.
      await lease.assertHeld()
      const current = await requireGitCheckout(scope, sessionId, input.repository)

      if (!samePullBinding(row.binding, pullBinding(current.checkout)))
        throw new AppError(409, 'project_pr_target_changed', 'The Task checkout changed.')
      const freshTask = await resourceConversation(actor(scope, sessionId), true)
      const freshToken = await pullToken(freshTask, input.installationId)
      const fresh = await resolvePullTarget(
        await readPullCheckout(scope, current.checkout),
        input,
        freshToken,
      )

      assertExpectedTarget(fresh.target, input.expected)
      if (!(await githubCapabilities(input.installationId)).review)
        throw new AppError(
          403,
          'project_github_permission',
          'The selected installation cannot create pull requests.',
        )
      if (!fresh.baseWritable)
        throw new AppError(
          409,
          'project_pr_base_unavailable',
          'The base repository cannot receive pull requests.',
        )
      if (!fresh.pushed)
        throw new AppError(
          409,
          'project_pr_not_pushed',
          'Push the selected branch explicitly from Git before creating its pull request.',
        )
      if (
        fresh.target.headRepositoryId === fresh.target.baseRepositoryId &&
        input.base === fresh.target.head
      )
        throw new AppError(400, 'project_pr_base_invalid', 'Choose a different base branch.')
      if (!(await readBranch(freshToken, fresh.target.baseRepository, input.base)))
        throw new AppError(
          409,
          'project_pr_base_invalid',
          'The selected base branch does not exist on GitHub.',
        )
      await lease.assertHeld()

      return freshToken
    })

    return await completePull(scope, sessionId, result)
  } finally {
    await lease.release()
  }
}

export async function settleProjectPull(
  scope: ProjectScope,
  sessionId: string,
  input: z.infer<typeof pullSettleInput>,
) {
  const { checkout, task, token, target, dirty } = await verifiedCheckout(
    scope,
    sessionId,
    input,
    true,
  )

  assertExpectedTarget(target, input.expected)
  const pull = await readExactPull(token, target, input.number)
  const resource = linkedResource(task, target, input.installationId, pull.number)
  const candidates = await links()
    .find({ ...scope, sessionId, resourceId: input.resourceId })
    .toArray()

  if (
    !resource ||
    resource.id !== input.resourceId ||
    !candidates.some((row) => samePullBinding(row.binding, pullBinding(checkout)))
  )
    throw new AppError(
      409,
      'project_pr_link_required',
      'Link this checkout’s pull request before settling the Task.',
    )
  if (!isMerged(pull) || dirty || pull.head.sha !== target.commit)
    throw new AppError(
      409,
      'project_pr_not_settled',
      'The current checkout must be clean and match the merged pull request head.',
    )
  await linkPull(scope, sessionId, pullBinding(checkout), target, input.installationId, pull)

  return organizeProjectTask(scope, sessionId, { settled: true })
}
