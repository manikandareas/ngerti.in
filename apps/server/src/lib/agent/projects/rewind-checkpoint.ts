import { hostCommand } from './native-command'
import { randomUUID } from 'node:crypto'
import { AppError } from '@/lib/errors'
import { parseGitChanges } from './git-read'
import { runProjectCommand, quoteProjectArgument as quote } from './host'
import { runRepositoryCheckpoint } from './project-run-store'
import { restoreCheckpointCommand } from './restore-command'
import { requireComplete, restoreRef, sameCheckout } from './restores'
import { captureProjectSnapshot } from './snapshots'
import { runProjectOperation, operationStatus, reconcileProjectOperation } from './operations'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'
import type { ProjectSnapshot } from './snapshots'
import type { ProjectRun } from './project-runs'

export type RewindCheckpoint = {
  checkout: TaskCheckout
  before: ProjectSnapshot
  target: ProjectSnapshot
  operationId: string
  compensateId: string
  files: string[]
  stagingChanges: boolean
}

// Reverse each captured change in a disposable Git index, newest first.
// A later manual change to another path survives. A conflict has no safe
// three-way result, so refuse the entire plan before touching any repository.
export async function buildRewind(
  scope: ProjectScope,
  checkout: TaskCheckout,
  runs: ProjectRun[],
): Promise<RewindCheckpoint> {
  const operationId = randomUUID()
  const before = requireComplete(
    await captureProjectSnapshot(
      scope,
      checkout.computer,
      checkout.path,
      restoreRef(operationId, 'before'),
    ),
  )
  const checkpoints = runs.map((run) => {
    const point = runRepositoryCheckpoint(run, checkout.selectedRepository)

    if (
      run.baselineKind === 'observed' ||
      run.endKind === 'recovered_observed' ||
      !sameCheckout(checkout, point.checkout)
    )
      throw new AppError(
        409,
        'project_checkpoint_review_only',
        'One of the turns has no trusted checkpoint for this checkout.',
      )

    return { baseline: requireComplete(point.baseline), end: requireComplete(point.end) }
  })
  const reverse = (key: 'commit' | 'indexTree') =>
    [
      'current=' + quote(before[key]!),
      ...checkpoints.flatMap(({ baseline, end }) => [
        'git read-tree --reset "$current" || exit 1',
        'git read-tree -i -m --aggressive ' +
          quote(end[key]!) +
          ' "$current" ' +
          quote(baseline[key]!) +
          ' || exit 1',
        'current=$(git write-tree) || exit 1',
      ]),
    ].join('\n')
  const script = `cd -- ${quote(checkout.path)} || exit 1
temp=$(mktemp -d "\${TMPDIR:-/tmp}/ngertiin-undo.XXXXXXXX") || exit 1
trap 'rm -rf -- "$temp"' EXIT
export GIT_INDEX_FILE="$temp/index"
${reverse('indexTree')}
printf '%s\\n' "$current"
git update-ref ${quote(restoreRef(operationId, 'target-index'))} "$current" || exit 1
${reverse('commit')}
printf '%s\\n' "$current"
git update-ref ${quote(restoreRef(operationId, 'target'))} "$current" || exit 1
git diff --no-ext-diff --no-textconv --name-status -z -M ${quote(before.commit)} "$current" --`
  const result = await runProjectCommand(
    scope,
    checkout.computer,
    hostCommand(checkout.path, script, 'rewind', {
      before,
      checkpoints,
      indexRef: restoreRef(operationId, 'target-index'),
      targetRef: restoreRef(operationId, 'target'),
    }),
  )
  const [indexTree, commit] = result.stdout.split('\n', 2)

  if (
    result.exitCode ||
    !indexTree ||
    !commit ||
    ![indexTree, commit].every((value) => /^[0-9a-f]{40,64}$/.test(value))
  )
    throw new AppError(
      409,
      'project_rewind_conflict',
      'Later changes overlap this turn, or the checkpoint is unavailable. Keep the files and rewind the conversation only.',
    )
  const diff = parseGitChanges(result.stdout.slice(indexTree.length + commit.length + 2), '')

  if (diff.truncated || diff.files.length > 300)
    throw new AppError(
      409,
      'project_rewind_limit',
      'The set of affected files is too large for safe review.',
    )
  const target = { ...before, commit, indexTree }

  return {
    operationId,
    compensateId: randomUUID(),
    checkout,
    before,
    target,
    files: diff.files.map((row) => (row.oldPath ? row.oldPath + ' → ' + row.path : row.path)),
    stagingChanges: indexTree !== before.indexTree,
  }
}

export async function verifyRewind(
  scope: ProjectScope,
  row: RewindCheckpoint,
  phase: 'before' | 'after' | 'reverted',
) {
  const { checkout, before, target } = row
  const expected = phase === 'after' ? target : before
  const script = restoreCheckpointCommand(
    checkout.path,
    expected,
    phase === 'before' ? target : expected,
    restoreRef(randomUUID(), 'check'),
    true,
  )
  const result = await runProjectCommand(scope, checkout.computer, script)

  if (result.exitCode)
    throw new AppError(
      409,
      'project_rewind_stale',
      'The checkout, HEAD or index changed, or a file cannot be restored safely. Refresh the preview.',
    )
}
export async function rewindReceipt(scope: ProjectScope, operationId: string) {
  try {
    const prior = await operationStatus(scope, operationId)

    return prior.status === 'unknown' ? await reconcileProjectOperation(scope, operationId) : prior
  } catch (error) {
    if (error instanceof AppError && error.code === 'project_operation_missing') return null
    throw error
  }
}
export async function applyRewind(scope: ProjectScope, row: RewindCheckpoint, compensate = false) {
  const { checkout } = row
  const [before, target, id] = compensate
    ? ([row.target, row.before, row.compensateId] as const)
    : ([row.before, row.target, row.operationId] as const)

  await runProjectOperation(
    scope,
    checkout.computer,
    id,
    compensate ? 'rewind_compensation' : 'rewind_files',
    JSON.stringify([
      checkout.path,
      before.commit,
      before.indexTree,
      target.commit,
      target.indexTree,
    ]),
    restoreCheckpointCommand(checkout.path, before, target, restoreRef(id, 'backup')),
  )
  await verifyRewind(scope, row, compensate ? 'reverted' : 'after')
}

export async function compensateRewind(
  scope: ProjectScope,
  points: RewindCheckpoint[],
  assertHeld: () => Promise<void>,
) {
  let unresolved = false

  for (const row of [...points].reverse()) {
    try {
      await assertHeld()
      const prior = await rewindReceipt(scope, row.operationId)

      if (!prior) continue
      if (prior.status === 'failed' && prior.exitCode !== 27) continue
      if (prior.status !== 'succeeded') {
        unresolved = true
        continue
      }
      const rollback = await rewindReceipt(scope, row.compensateId)

      if (rollback?.status === 'succeeded') await verifyRewind(scope, row, 'reverted')
      else if (rollback) unresolved = true
      else await applyRewind(scope, row, true)
    } catch {
      unresolved = true
    }
  }

  return !unresolved
}
