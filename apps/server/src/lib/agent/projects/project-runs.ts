import { logError } from '@/lib/observability'
import { captureProjectSnapshot } from './snapshots'
import { validateTaskWorkspace } from './task-binding'
import type { ProjectScope } from './host'
import { projectRuns } from './project-run-store'

import { beginCheckoutRun } from './project-run-start'

export async function beginProjectRun(
  scope: ProjectScope,
  sessionId: string,
  runtimeId: string | undefined,
  streamId: string,
  signal?: AbortSignal,
  promptMessageId?: string,
) {
  const checkout = await validateTaskWorkspace(scope, sessionId, runtimeId)

  return checkout
    ? beginCheckoutRun(scope, checkout, streamId, signal, captureProjectSnapshot, {
        promptMessageId,
      })
    : undefined
}

export async function listProjectRuns(scope: ProjectScope, sessionId: string, runId?: string) {
  // Recovery is best-effort and never hides the durable receipt if the
  // Computer or native status cannot be reached.
  if (!runId) {
    const { reconcileObservedProjectRuns } = await import('./project-run-recovery')

    await reconcileObservedProjectRuns(scope, sessionId).catch((error) =>
      logError('agent.project_checkpoint.reconcile_list_failed', error, { session_id: sessionId }),
    )
  }
  const rows = await projectRuns()
    .find({ ...scope, sessionId, ...(runId ? { _id: runId } : {}) })
    .sort({ createdAt: -1 })
    .limit(50)
    .toArray()

  return rows.map((row) => ({
    id: row._id,
    streamId: row.streamId,
    workspaceId: row.checkout.workspaceId,
    path: row.checkout.path,
    state: row.state,
    reason: row.reason,
    origin: row.origin ?? 'interactive',
    baselineKind: row.baselineKind ?? 'before_prompt',
    endKind: row.endKind,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    baseline: row.baseline,
    end: row.end,
    repositories: row.repositories,
    attribution: 'observed_changes' as const,
  }))
}

export {
  nativeProjectExecution,
  nativeProjectRunKey,
  projectRuns,
  requireProjectRun,
  runRepositoryCheckpoint,
} from './project-run-store'
export type { NativeProjectExecution, ProjectRun } from './project-run-store'

export { beginCheckoutRun } from './project-run-start'
