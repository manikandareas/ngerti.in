import {
  canPush,
  githubPullState,
  githubResourceEvents,
  githubStatusCommit,
  pullStateSet,
} from './resource-events'
import { createHash } from 'node:crypto'
import { agentConversations, getConversationBySessionId } from './db'
import { commitPullKeys } from './github-commit-pulls'
import {
  githubHealthTargets,
  githubUnattachedSuiteCommit,
  refreshLinkedPullHealth,
} from './resource-webhook-health'
import { allowedResourceRecipients, resourceCredentialAllowed } from './session-resource-lookup'
import { enqueueResourceTurn } from './thread-queue'
import type { SessionResource } from './session-resources'

export { githubPullState, githubResourceEvents, githubStatusCommit } from './resource-events'
export type ResourceTurn = {
  sessionId: string
  resourceId: string
  messageId: string
  watchDigest?: string
  summary: string
}

/**
 * Refreshes the tags an event may change and returns the open PRs of a status's
 * commit, resolved once so the wakeups can reuse them. A tag that can't refresh
 * keeps its last health.
 */
async function refreshHealth(
  event: string,
  payload: unknown,
  statusCommit: ReturnType<typeof githubStatusCommit>,
) {
  // A fork PR's check suite names no PRs; like a status, its commit finds them.
  const commit = statusCommit ?? githubUnattachedSuiteCommit(event, payload)
  const commitPulls = commit ? await commitPullKeys(commit) : []

  await refreshLinkedPullHealth(
    commit ? commitPulls.map((key) => ({ ...commit, key })) : githubHealthTargets(event, payload),
  )

  return commitPulls
}

export async function routeResourceWebhook(event: string, payload: unknown, deliveryId: string) {
  const pullState = githubPullState(event, payload)

  if (pullState) {
    await agentConversations().updateMany(
      { _id: { $in: await allowedResourceRecipients(pullState.key) } },
      {
        // Merged or closed is the whole story; reopening or readying re-reads the health below.
        $set: pullStateSet(pullState),
      },
      { arrayFilters: [{ 'resource.key': pullState.key, 'resource.watch': { $exists: false } }] },
    )
  }
  const statusCommit = githubStatusCommit(event, payload, true)
  const commitPulls = await refreshHealth(event, payload, statusCommit)
  let events = githubResourceEvents(event, payload)

  if (statusCommit)
    events = githubStatusCommit(event, payload)
      ? commitPulls.map((key) => ({
          key,
          installationId: statusCommit.installationId,
          actor: undefined,
          summary: `GitHub status.${statusCommit.state ?? ''} (${statusCommit.context}).`,
        }))
      : []

  if (!events.length) return
  if (!deliveryId || deliveryId.length > 200)
    throw new Error('A bounded GitHub delivery ID is required')
  let actorAllowed: Promise<boolean> | undefined

  for (const routed of events) {
    const conversations = agentConversations().find({
      'linkedResources.key': routed.key,
    })

    for await (const conversation of conversations) {
      const resource = conversation.linkedResources?.find((entry) => entry.key === routed.key)

      if (!resource) continue
      // A merged or closed PR hears the event that ended it, not late CI or redeliveries after.
      if (resource.state !== 'open' && pullState?.key !== routed.key) continue
      if (!(await resourceCredentialAllowed(conversation, resource))) continue
      // Only people who can push may wake a session; checked once, after a linked PR matches.
      if (routed.actor) {
        actorAllowed ??= canPush(routed.installationId, routed.actor.repository, routed.actor.login)
        if (!(await actorAllowed)) return
      }
      if (resource.watch) {
        if (resource.watch.mode !== 'off')
          await (await import('./projects/github-watch')).observeGithub(conversation, resource)
        continue
      }
      const messageId = createHash('sha256')
        .update(JSON.stringify([conversation.sessionId, resource.id, deliveryId]))
        .digest('hex')

      await enqueueResourceTurn({
        sessionId: conversation.sessionId,
        resourceId: resource.id,
        messageId,
        summary: routed.summary,
      })
    }
  }
}

export async function authorizedResourceTurn(data: ResourceTurn) {
  const conversation = await getConversationBySessionId(data.sessionId)
  const resource: SessionResource | undefined = conversation?.linkedResources?.find(
    (entry) => entry.id === data.resourceId,
  )

  if (!conversation || !resource || !(await resourceCredentialAllowed(conversation, resource)))
    return null

  if (
    conversation.archivedAt ||
    resource.watch?.mode === 'off' ||
    resource.watch?.mode === 'notify' ||
    (data.watchDigest &&
      (resource.watch?.digest !== data.watchDigest || resource.watch?.paused === 'access'))
  )
    return null

  return { conversation, resource }
}
