import { agentConversations, liveAttachment } from '../db/shared'
import { sameRuntimeUrl } from '../devices/local-runtime/address'
import { probeExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import type { AgentConversation } from '../db/shared'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'
import type { NativeProjectExecution, ProjectRun } from './project-run-store'
import type { SessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'

export type RuntimeProjectObservation = {
  scope: ProjectScope
  sessionId: string
  runtimeId?: string
  nativeSessionId?: string
  runtimeUrl?: string
  snapshot?: SessionExecutionState
}
export type RuntimeProjectEnd = { complete: boolean; observation: RuntimeProjectObservation }
export const pendingStates: ProjectRun['state'][] = ['capturing', 'awaiting_end', 'pending']

export function sameCheckout(a: TaskCheckout, b: TaskCheckout) {
  return (
    a.path === b.path &&
    a.repositoryRoot === b.repositoryRoot &&
    a.workspaceId === b.workspaceId &&
    a.projectId === b.projectId &&
    a.runtimeId === b.runtimeId &&
    a.sessionId === b.sessionId &&
    a.computer.ownerId === b.computer.ownerId &&
    a.computer.deviceId === b.computer.deviceId &&
    JSON.stringify(a.repositories?.map((r) => [r.relativePath, r.path]) ?? []) ===
      JSON.stringify(b.repositories?.map((r) => [r.relativePath, r.path]) ?? [])
  )
}

export async function currentTask(observation: RuntimeProjectObservation) {
  const { scope, sessionId, runtimeId, nativeSessionId, runtimeUrl } = observation

  if (!runtimeId || !nativeSessionId) return null
  const task = await agentConversations().findOne({
    sessionId,
    userId: scope.ownerId,
    teamId: scope.teamId,
    runtimeId,
  })
  const attachment = liveAttachment(task)

  if (
    !task?.workspace?.computer ||
    (task.workspace.state && task.workspace.state !== 'ready') ||
    attachment?.openabSessionId !== nativeSessionId ||
    (runtimeUrl && !sameRuntimeUrl(attachment.runtimeUrl, runtimeUrl))
  )
    return null

  return task
}

export const boundCheckout = (task: AgentConversation): TaskCheckout => ({
  path: task.workspace!.path,
  repositoryRoot: null,
  sessionId: task.sessionId,
  runtimeId: task.runtimeId!,
  computer: task.workspace!.computer!,
  projectId: task.workspace!.projectId,
  workspaceId: task.workspace!.workspaceId,
})

export function matchesExecution(
  observation: RuntimeProjectObservation,
  native: NativeProjectExecution,
  snapshot: SessionExecutionState | undefined,
  state: 'active' | 'finished',
) {
  return (
    observation.nativeSessionId === native.sessionId &&
    snapshot?.epoch === native.epoch &&
    snapshot.execution?.id === native.executionId &&
    snapshot.execution.state === state
  )
}

export function idleForCheckpoint(snapshot: SessionExecutionState) {
  return (
    snapshot.state === 'idle' &&
    snapshot.actions?.send === true &&
    !snapshot.requestPending &&
    !snapshot.requests?.length &&
    !snapshot.automation?.running &&
    !snapshot.automation?.pending.length &&
    !snapshot.tools?.some(
      (tool) =>
        tool.terminal?.status === 'running' ||
        ['pending', 'in_progress', 'running'].includes(tool.status ?? ''),
    ) &&
    !Object.values(snapshot.asyncTasks ?? {}).some(
      (task) => !['completed', 'failed', 'cancelled', 'stopped'].includes(task.state),
    )
  )
}

export const probe = async (task: AgentConversation) =>
  probeExecutionState(task, 3000).catch(() => null)

export function currentBinding(task: AgentConversation, checkout: TaskCheckout) {
  return (
    task.workspace?.path === checkout.path &&
    task.workspace.workspaceId === checkout.workspaceId &&
    task.workspace.projectId === checkout.projectId &&
    task.workspace.computer?.ownerId === checkout.computer.ownerId &&
    task.workspace.computer.deviceId === checkout.computer.deviceId &&
    task.runtimeId === checkout.runtimeId
  )
}

export async function verifyExecution(
  observation: RuntimeProjectObservation,
  checkout: TaskCheckout,
  native: NativeProjectExecution | undefined,
  state: 'active' | 'finished',
) {
  const task = await currentTask(observation)

  if (!task || !currentBinding(task, checkout)) return false
  if (!native) return true // Legacy local observer: no exact native identity, review-only baseline.
  const snapshot = await probe(task)

  return Boolean(
    snapshot &&
    matchesExecution(observation, native, snapshot, state) &&
    (state === 'active' ? snapshot.state === 'active' : idleForCheckpoint(snapshot)),
  )
}
