import { createHash, randomUUID } from 'node:crypto'
import { redisEnabled } from '@/lib/redis'
import { logEvent } from '@/lib/observability'
import { codeQueueHeld } from '../code-queue-store'
import { agentConversations } from '../db/shared'
import { resolveResource, resourceCredentialAllowed } from '../session-resource-lookup'
import { enqueueResourceTurn } from '../thread-queue'
import { observedRevision } from './github-permissions'
import type { AgentConversation } from '../db/shared'
import type { SessionResource } from '../session-resources'

const interval = 5 * 60_000
const active = (resource: SessionResource) =>
  resource.provider === 'github' &&
  resource.watch &&
  resource.watch.mode !== 'off' &&
  !resource.watch.paused
const identity = (task: AgentConversation) => ({
  sessionId: task.sessionId,
  userId: task.userId,
  teamId: task.teamId,
  archivedAt: { $exists: false as const },
})
const allowed = async (task: AgentConversation, item: SessionResource) => {
  const fresh = await agentConversations().findOne({
    ...identity(task),
    linkedResources: { $elemMatch: { id: item.id, 'watch.revision': item.watch!.revision } },
  })

  return fresh && (await resourceCredentialAllowed(fresh, item)) ? fresh : null
}

async function deliver(task: AgentConversation, resource: SessionResource) {
  const watch = resource.watch!

  if (
    !watch.pending ||
    watch.mode !== 'wake' ||
    watch.paused === 'access' ||
    task.projectRecoveryId ||
    (await codeQueueHeld(task.userId, task.sessionId)) ||
    !(await allowed(task, resource))
  )
    return
  const delivery = {
    sessionId: task.sessionId,
    resourceId: resource.id,
    messageId: watch.pending,
    watchDigest: watch.digest,
    summary:
      resource.kind === 'issue'
        ? 'A linked GitHub issue changed.'
        : 'A linked pull request has a new revision or status.',
  }

  if (redisEnabled()) await enqueueResourceTurn(delivery)
  else await (await import('../resource-turn')).executeResourceTurn(delivery)
  await agentConversations().updateOne(
    {
      ...identity(task),
      linkedResources: { $elemMatch: { id: resource.id, 'watch.pending': watch.pending } },
    },
    { $unset: { 'linkedResources.$.watch.pending': '' } },
  )
}

// Both webhook and fallback reads project the current provider state. Neither a
// delivery ID nor an out-of-order webhook body is a revision of a pull request.
export async function observeGithub(task: AgentConversation, item: SessionResource) {
  if (
    !item.watch ||
    !item.number ||
    !item.repository ||
    task.archivedAt ||
    item.provider !== 'github'
  )
    return
  if (!active(item) && !item.watch.pending) return
  const filter = {
    ...identity(task),
    linkedResources: {
      $elemMatch: {
        id: item.id,
        key: item.key,
        'watch.revision': item.watch.revision,
        'watch.digest': item.watch.digest,
        ...(item.watch.pending ? { 'watch.pending': item.watch.pending } : {}),
      },
    },
  }
  const pause = () =>
    agentConversations().updateOne(filter, {
      $set: { 'linkedResources.$.watch.paused': 'access' },
      $unset: { 'linkedResources.$.watch.pending': '' },
    })

  if (!(await allowed(task, item))) {
    await pause()

    return
  }
  const fresh = await resolveResource(
    task,
    task.userId,
    {
      provider: 'github',
      repository: item.repository,
      number: item.number,
      installationId: Number(item.integrationId),
    },
    item,
  )

  if (fresh.resourceId !== item.resourceId || !(await allowed(task, item))) {
    await pause()

    return
  }
  const digest = observedRevision(fresh)
  const timestamp = new Date()
  const changed = digest !== item.watch.digest

  if (!changed && item.watch.pending) {
    await deliver(task, item)

    return
  }
  const pending =
    changed && item.watch.mode === 'wake'
      ? createHash('sha256')
          .update(JSON.stringify([task.sessionId, item.id, digest]))
          .digest('hex')
      : undefined
  const watch: NonNullable<SessionResource['watch']> = {
    ...item.watch,
    digest,
    ...(changed ? { revision: randomUUID(), changedAt: timestamp.toISOString(), pending } : {}),
    ...(fresh.state !== 'open' ? { paused: 'finished' as const } : {}),
  }

  // A pending wake from an older observation is only valid for that revision.
  if (!pending) delete watch.pending
  const updated = await agentConversations().updateOne(filter, {
    $set: {
      'linkedResources.$.watch': watch,
      'linkedResources.$.title': fresh.title,
      'linkedResources.$.state': fresh.state,
      'linkedResources.$.checkedAt': timestamp.toISOString(),
      'linkedResources.$.url': fresh.url,
      ...(fresh.headCommit ? { 'linkedResources.$.headCommit': fresh.headCommit } : {}),
      ...(fresh.providerUpdatedAt
        ? { 'linkedResources.$.providerUpdatedAt': fresh.providerUpdatedAt }
        : {}),
      ...(fresh.kind !== 'issue'
        ? {
            'linkedResources.$.health': fresh.health ?? null,
            'linkedResources.$.draft': !!fresh.draft,
          }
        : {}),
      ...(fresh.mergedAt ? { 'linkedResources.$.mergedAt': fresh.mergedAt } : {}),
      ...(changed ? { lastActiveAt: timestamp } : {}),
    },
  })

  if (updated.modifiedCount && pending) await deliver(task, { ...item, ...fresh, watch })
}

export function startGithubWatches() {
  let busy = false
  const tick = async () => {
    if (busy) return
    busy = true
    try {
      const before = new Date(Date.now() - interval).toISOString()
      const tasks = agentConversations()
        .find({
          archivedAt: { $exists: false },
          'workspace.projectId': { $exists: true },
          linkedResources: {
            $elemMatch: {
              provider: 'github',
              'watch.mode': { $in: ['notify', 'wake'] },
              $or: [
                { 'watch.pending': { $exists: true } },
                {
                  'watch.paused': { $exists: false },
                  $or: [{ checkedAt: { $lt: before } }, { checkedAt: { $exists: false } }],
                },
              ],
            },
          },
        })
        .limit(40)

      for await (const task of tasks) {
        for (const item of task.linkedResources ?? []) {
          if (
            !item.watch ||
            (!item.watch.pending && (!active(item) || (item.checkedAt && item.checkedAt >= before)))
          )
            continue
          await observeGithub(task, item).catch(() =>
            logEvent('warn', 'agent.github_watch.unavailable', { session_id: task.sessionId }),
          )
        }
      }
    } finally {
      busy = false
    }
  }
  const timer = setInterval(
    () => void tick().catch(() => logEvent('warn', 'agent.github_watch.sweep_failed', {})),
    30_000,
  )

  timer.unref()

  return () => clearInterval(timer)
}
