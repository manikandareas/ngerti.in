import { resourceConversation } from '../session-resources'
import { githubCapabilities } from './github-links'
import { requireGitCheckout } from './git-read'
import { readPullCheckout, pullInstallations } from './pull-context'
import {
  assertExpectedTarget,
  pullReviewDetails,
  pullToken,
  pullView,
  readExactPull,
  readPulls,
  resolvePullTarget,
} from './pull-provider'
import { listPullOperations, pullBinding } from './pull-operations'
import type { PullNumber, PullSelection } from './pull-provider'
import type { ProjectScope } from './host'

import { actor, linkedResource, linkPull } from './pull-links'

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
