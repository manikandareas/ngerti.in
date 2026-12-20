import { createHash } from 'node:crypto'
import { ObjectId } from 'mongodb'
import { z } from 'zod'
import {
  listRuntimeQuotas,
  requireRuntimeInstance,
} from '@/lib/claude-code-preview/runtime-catalog'
import { usedUp } from '@/lib/claude-code-preview/runtime-quota-shape'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { redisEnabled } from '@/lib/redis'
import { codeQueue } from '../code-queue-store'
import { boundProviderConnectionId } from '../db/credential-source'
import { routineAccount } from '../routine-placement'
import { assertCanCreateTrigger } from '../trigger-access'
import { agentTriggers } from '../trigger-db'
import { runtimeMatchesProjectComputer } from './computer'
import { confirmUsageReset } from './routine-reset'
import { requireProject } from './store'
import { requireTaskCheckout } from './task-binding'
import type { AgentConversation } from '../db/shared'
import type { CreateTriggerInput, TriggerCallerContext } from '../trigger-service/shared'
import type { ConversationTriggerRun } from '../conversation-trigger-run'

const policyInput = z
  .object({
    projectId: z.string().uuid(),
    workspaceId: z.string().min(1).max(128),
    target: z.enum(['current', 'new-worktree']),
    continueAtReset: z
      .object({
        runtimeId: z.string().min(1).max(500),
        messageCount: z.number().int().nonnegative(),
      })
      .strict()
      .optional(),
    resumeAtReset: z.boolean().default(false),
  })
  .strict()

export type ProjectRoutineBinding = z.infer<typeof policyInput> & {
  runtimeId: string
  computerId: string
  folderHash: string
  providerConnectionId?: string
  resetStopSequence?: number
  accountKey?: string
  localAuth: string
  runtimeBinding?: string
  model?: string
}
export type ProjectDelivery = {
  state: 'preparing' | 'queued' | 'started' | 'completed' | 'failed' | 'blocked' | 'waiting'
  at: Date
  sessionId?: string
  reason?: string
  resetAt?: Date
}
export type Occurrence = {
  _id: string
  triggerId: string
  revision: number
  stamp: ConversationTriggerRun
  userId: string
  teamId: string
  sourceId: string
  sessionId: string
  childWorkspaceId?: string
  stopSequence: number
  createdAt: Date
  state: ProjectDelivery['state']
  resetAt?: Date
}
export const occurrences = () => db().collection<Occurrence>('agent_project_occurrences')
export const hash = (value: string) => createHash('sha256').update(value).digest('hex')
export const unavailable = () =>
  new AppError(
    409,
    'routine_binding_changed',
    'Review the selected Task, checkout and connection before running this Routine.',
  )

function localAuth(runtime: Awaited<ReturnType<typeof requireRuntimeInstance>>) {
  return runtime.local?.customProvider
    ? 'custom'
    : runtime.local?.apiKey
      ? 'api-key'
      : runtime.local?.credentialExpiresAt
        ? 'token'
        : 'account'
}
export async function bindProjectRoutine(
  target: AgentConversation,
  input: CreateTriggerInput,
  ctx: TriggerCallerContext,
): Promise<ProjectRoutineBinding | undefined> {
  const { projectPolicy, onceAt } = input
  const workspace = target.workspace

  if (
    onceAt &&
    (input.triggerType !== 'cron' ||
      input.cronExpression ||
      !Number.isFinite(onceAt.getTime()) ||
      onceAt.getTime() <= Date.now())
  )
    throw new AppError(
      400,
      'routine_time_invalid',
      'Choose one future run time without a recurring schedule.',
    )
  if (!workspace?.projectId || !['cron', 'webhook'].includes(input.triggerType)) {
    if (projectPolicy !== undefined || onceAt) throw unavailable()

    return
  }
  if (
    !target.teamId ||
    target.userId !== ctx.userId ||
    target.archivedAt ||
    !target.runtimeId ||
    !workspace.computer ||
    !workspace.workspaceId
  )
    throw unavailable()
  if (input.triggerType === 'cron' && !redisEnabled())
    throw new AppError(
      409,
      'scheduler_unavailable',
      'Scheduling is offline. Reconnect the scheduler first.',
    )
  const parsed = policyInput.safeParse(
    projectPolicy === undefined
      ? { projectId: workspace.projectId, workspaceId: workspace.workspaceId, target: 'current' }
      : projectPolicy,
  )

  if (
    !parsed.success ||
    parsed.data.projectId !== workspace.projectId ||
    parsed.data.workspaceId !== workspace.workspaceId ||
    (parsed.data.resumeAtReset && input.triggerType !== 'cron') ||
    (ctx.source !== 'user' && (parsed.data.target !== 'current' || parsed.data.resumeAtReset))
  )
    throw unavailable()
  const { task, checkout } = await requireTaskCheckout(
    { teamId: target.teamId, ownerId: target.userId },
    target.sessionId,
  )

  if (
    parsed.data.target === 'new-worktree' &&
    !checkout.repositoryRoot &&
    !checkout.repositories?.length
  )
    throw new AppError(
      409,
      'project_git_required',
      'Choose a Git checkout to create isolated tasks.',
    )
  const runtime = await requireRuntimeInstance(target.teamId, target.runtimeId, target.userId)
  const providerConnectionId = await boundProviderConnectionId(target)

  const placement = await routineAccount(task, runtime, providerConnectionId)
  const continuation = parsed.data.continueAtReset
  let resetStopSequence: number | undefined

  if (continuation) {
    const account = runtime.local?.accountKey

    if (
      ctx.source !== 'user' ||
      parsed.data.target !== 'current' ||
      parsed.data.resumeAtReset ||
      !onceAt ||
      providerConnectionId ||
      !account ||
      localAuth(runtime) !== 'account' ||
      runtime.local?.signedIn === false ||
      runtime.status !== 'active' ||
      runtime.notReady ||
      continuation.runtimeId !== task.runtimeId ||
      continuation.messageCount !== task.messageCount ||
      task.projectRecoveryId ||
      task.archivedAt
    )
      throw unavailable()
    resetStopSequence = await confirmUsageReset(target.teamId, task, runtime, account, onceAt)
  }

  return {
    ...(resetStopSequence === undefined ? {} : { resetStopSequence }),
    ...parsed.data,
    runtimeId: target.runtimeId,
    computerId: workspace.computer.deviceId,
    ...placement,
    localAuth: localAuth(runtime),
    folderHash: hash(workspace.path),
    ...(providerConnectionId ? { providerConnectionId } : {}),
    ...(runtime.local?.accountKey ? { accountKey: runtime.local.accountKey } : {}),
  }
}

export async function authorize(occ: Occurrence, checkChild: boolean) {
  const { userId, teamId, sourceId } = occ
  const trigger = await agentTriggers().findOne({
    _id: new ObjectId(occ.triggerId),
    userId,
    teamId,
    targetSessionId: sourceId,
    enabled: true,
    configRevision: occ.revision,
  })
  const binding = trigger?.projectBinding

  if (!trigger || !binding || (trigger.expiresAt && trigger.expiresAt.getTime() <= Date.now()))
    throw unavailable()
  await assertCanCreateTrigger({ userId, teamId })
  const queue = await codeQueue(userId, sourceId)

  if (
    queue?.hold ||
    (queue?.stopSequence ?? 0) !== occ.stopSequence ||
    (binding.continueAtReset && binding.resetStopSequence !== occ.stopSequence)
  )
    throw new AppError(409, 'routine_queue_held', 'This occurrence was blocked by Stop.')
  const scope = { teamId, ownerId: userId }
  const project = await requireProject(scope, binding.projectId)

  if (
    project.archivedAt ||
    project.unregisteredAt ||
    project.computer.deviceId !== binding.computerId
  )
    throw unavailable()
  const { task, checkout } = await requireTaskCheckout(scope, sourceId)

  if (
    task.archivedAt ||
    task.projectRecoveryId ||
    task.runtimeId !== binding.runtimeId ||
    checkout.projectId !== binding.projectId ||
    checkout.workspaceId !== binding.workspaceId ||
    hash(checkout.path) !== binding.folderHash ||
    (await boundProviderConnectionId(task)) !== binding.providerConnectionId
  )
    throw unavailable()
  const runtime = await requireRuntimeInstance(teamId, binding.runtimeId, userId)
  const current = await routineAccount(task, runtime, binding.providerConnectionId)

  if (
    binding.runtimeBinding &&
    (binding.runtimeBinding !== current.runtimeBinding || binding.model !== current.model)
  )
    throw unavailable()
  if (
    runtime.status !== 'active' ||
    runtime.notReady ||
    !runtimeMatchesProjectComputer(runtime, project.computer) ||
    (!binding.providerConnectionId &&
      (runtime.local?.signedIn === false ||
        localAuth(runtime) !== binding.localAuth ||
        (binding.accountKey && runtime.local?.accountKey !== binding.accountKey)))
  )
    throw unavailable()
  if (checkChild && occ.sessionId !== sourceId) {
    const { task: child, checkout: childCheckout } = await requireTaskCheckout(scope, occ.sessionId)

    if (
      child.archivedAt ||
      child.projectRecoveryId ||
      child.projectFork?.sourceSessionId !== sourceId ||
      childCheckout.projectId !== binding.projectId ||
      childCheckout.workspaceId === checkout.workspaceId ||
      childCheckout.workspaceId !== occ.childWorkspaceId ||
      child.runtimeId !== binding.runtimeId ||
      (await boundProviderConnectionId(child)) !== binding.providerConnectionId ||
      (await codeQueue(userId, occ.sessionId))?.hold
    )
      throw unavailable()
  }
  const [quota] = binding.providerConnectionId ? [] : await listRuntimeQuotas(teamId, [runtime])

  if (
    binding.continueAtReset &&
    (!binding.accountKey ||
      !trigger.onceAt ||
      trigger.onceAt.getTime() > Date.now() ||
      occ.stamp.kind !== 'scheduled' ||
      !quota?.available ||
      !quota.windows.length ||
      (quota.accountKey && quota.accountKey !== binding.accountKey) ||
      task.messageCount !== binding.continueAtReset.messageCount)
  )
    throw unavailable()

  return { trigger, binding, task, scope, limit: usedUp(quota), quota }
}
