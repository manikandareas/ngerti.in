import { hostCommand } from './native-command'
import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { comparisonRepositories, requireAttemptGroup } from './attempts'
import { assertSharedCheckoutIdle, runCheckoutMutation } from './checkout-mutation'
import { requireGitCheckout } from './git-read'
import { gitStateCommand, guardGitState } from './git-state'
import { quoteProjectArgument as quote, runProjectCommand } from './host'
import { inspectRepository } from './repositories'
import { restoreCheckpointCommand } from './restore-command'
import { restoreRef, requireComplete, sameCheckout } from './restores'
import { captureProjectSnapshot } from './snapshots'
import { requireProject } from './store'
import { assertTaskIdle } from './task-idle'
import { assertNoProjectTerminals } from './terminal-store'
import { requireProjectWorkspace } from './workspace-store'
import type { ProjectScope } from './host'
import type { ProjectSnapshot } from './snapshots'
import type { TaskCheckout } from './task-binding'

type Preview = ProjectScope & {
  _id: string
  projectId: string
  groupId: string
  sessionId: string
  repository?: string
  source: TaskCheckout
  destination: TaskCheckout
  before: ProjectSnapshot
  target: ProjectSnapshot
  sourceRevision: string
  rootRevision: string
  createdAt: Date
  appliedAt?: Date
}
const previews = () => db().collection<Preview>('agent_attempt_previews')
const changed = () =>
  new AppError(
    409,
    'project_attempt_stale',
    'The source or destination changed. Review the comparison again.',
  )

type Target = { projectId: string; groupId: string; sessionId: string; repository?: string }
async function endpoints(
  scope: ProjectScope,
  { projectId, groupId, sessionId, repository }: Target,
) {
  const group = await requireAttemptGroup(scope, projectId, groupId)
  const base = group.bases.find((entry) => entry.repository === repository)
  const child = group.children.find((item) => item.sessionId === sessionId)

  if (!child || !base) throw changed()
  const { checkout: source, task } = await requireGitCheckout(scope, sessionId, repository)

  if (
    !source.workspaceId ||
    source.projectId !== projectId ||
    task.projectRecoveryId ||
    task.archivedAt ||
    task.runtimeId !== child.runtimeId
  )
    throw changed()
  const worktree = await requireProjectWorkspace(scope, projectId, source.workspaceId)
  const workBase = repository
    ? worktree.repositories?.find((item) => item.relativePath === repository)?.baseCommit
    : worktree.baseCommit

  if (!worktree.managed || worktree.retention || workBase !== base.commit) throw changed()
  const project = await requireProject(scope, projectId)

  if (
    project.archivedAt ||
    project.unregisteredAt ||
    project.rootPath !== group.rootPath ||
    project.revision !== group.projectRevision
  )
    throw changed()
  const repo = (await comparisonRepositories(scope, project)).find(
    (row) => row.relativePath === (repository ?? ''),
  )

  if (
    !repo ||
    repo.sourcePath === source.path ||
    repo.commonDir !== (await inspectRepository(scope, project.computer, source.path))
  )
    throw changed()
  const destination: TaskCheckout = {
    path: repo.sourcePath,
    repositoryRoot: repo.sourcePath,
    computer: project.computer,
    projectId,
    sessionId,
    runtimeId: child.runtimeId,
  }

  await Promise.all([
    assertTaskIdle(task),
    assertSharedCheckoutIdle(source),
    assertNoProjectTerminals(source),
    assertNoProjectTerminals(destination),
  ])

  return { source, destination, base: base.commit }
}

export async function previewAttempt(scope: ProjectScope, input: Target) {
  const { source, destination, base } = await endpoints(scope, input)

  await assertSharedCheckoutIdle(destination)
  const _id = randomUUID()
  const capture = async (checkout: TaskCheckout, kind: string) => {
    const result = await runProjectCommand(
      scope,
      checkout.computer,
      hostCommand(
        checkout.path,
        'cd -- ' + quote(checkout.path) + ' && ' + gitStateCommand,
        'state',
      ),
    )
    const revision = result.stdout.split('\n')[0]!

    if (result.exitCode || !/^[a-f0-9]{64}$/.test(revision)) throw changed()

    return {
      revision,
      point: requireComplete(
        await captureProjectSnapshot(
          scope,
          checkout.computer,
          checkout.path,
          restoreRef(_id, kind),
        ),
      ),
    }
  }
  const [{ point: before, revision: rootRevision }, { point: side, revision: sourceRevision }] =
    await Promise.all([capture(destination, 'root'), capture(source, 'source')])
  // Merge the selected working snapshot in a disposable index. Refuse a
  // conflict, a partial patch or a binary file that could not be reviewed.
  const command = `cd -- ${quote(destination.path)} || exit 1
${guardGitState(rootRevision)}
temp=$(mktemp -d "\${TMPDIR:-/tmp}/ngertiin-review.XXXXXXXX") || exit 1
trap 'rm -rf -- "$temp"' EXIT
export GIT_INDEX_FILE="$temp/index"
git read-tree ${quote(before.commit)} || exit 1
git read-tree -i -m --aggressive ${quote(base)} ${quote(before.commit)} ${quote(side.commit)} || exit 1
result=$(git write-tree) || exit 1
git diff --no-color --no-ext-diff --no-textconv --no-renames ${quote(before.commit)} "$result" -- > "$temp/diff" || exit 1
[ "$(wc -c < "$temp/diff")" -le 100000 ] || exit 2
git update-ref ${quote(restoreRef(_id, 'target'))} "$result" || exit 1
printf '%s\\n' "$result"
cat "$temp/diff"
printf '\\nNGERTIIN_END\\n'`
  const result = await runProjectCommand(
    scope,
    destination.computer,
    hostCommand(destination.path, command, 'preview', {
      before,
      base,
      side,
      rootRevision,
      targetRef: restoreRef(_id, 'target'),
    }),
  )
  const [tree] = result.stdout.split('\n', 1)
  const end = '\nNGERTIIN_END\n'

  if (result.exitCode === 2 || (!result.exitCode && !result.stdout.endsWith(end)))
    throw new AppError(
      409,
      'project_attempt_large',
      'The full patch is too large to review here. Open the worktree to compare it manually.',
    )
  if (result.exitCode || !tree || !/^[a-f0-9]{40,64}$/.test(tree))
    throw new AppError(
      409,
      'project_attempt_overlap',
      'The changes overlap local work or require a manual merge. No files were changed.',
    )
  const patch = result.stdout.slice(tree.length + 1, -end.length)

  if (/^Binary files |^GIT binary patch|^.*mode (?:120000|160000)$|\uFFFD/m.test(patch))
    throw new AppError(
      409,
      'project_attempt_binary',
      'Review binary files, links and submodules manually in the worktree.',
    )
  if (!patch) return { patch: '', path: destination.path }
  const target = { ...before, commit: tree }

  await previews().insertOne({
    ...scope,
    ...input,
    _id,
    before,
    target,
    destination,
    source,
    rootRevision,
    sourceRevision,
    createdAt: new Date(),
  })

  return { patch, path: destination.path, operationId: _id }
}

export async function applyAttempt(scope: ProjectScope, input: Target, operationId: string) {
  const row = await previews().findOne({
    ...scope,
    _id: operationId,
    projectId: input.projectId,
    sessionId: input.sessionId,
    groupId: input.groupId,
  })

  if (!row || (row.repository ?? undefined) !== input.repository) throw changed()
  if (row.appliedAt) return { ok: true }
  if (Date.now() - row.createdAt.getTime() > 60 * 60_000) throw changed()
  const { destination, source, before, target } = row
  const guard = `(cd -- ${quote(source.path)} && ${guardGitState(row.sourceRevision)} true) || exit 19
cd -- ${quote(destination.path)} || exit 1
${guardGitState(row.rootRevision)}`
  const checks = {
    source: source.path,
    sourceRevision: row.sourceRevision,
    rootRevision: row.rootRevision,
  }
  const backupRef = restoreRef(operationId, 'backup')
  const command = hostCommand(
    destination.path,
    guard + restoreCheckpointCommand(destination.path, before, target, backupRef),
    'restore',
    { expected: before, target, backupRef, checks },
  )

  await runCheckoutMutation(
    scope,
    destination,
    operationId,
    'apply_attempt',
    JSON.stringify([row.sessionId, before.commit, target.commit]),
    command,
    async () => {
      const fresh = await endpoints(scope, input)

      if (!sameCheckout(fresh.destination, destination) || !sameCheckout(fresh.source, source))
        throw changed()
      const result = await runProjectCommand(
        scope,
        source.computer,
        hostCommand(destination.path, guard + 'true', 'guard', { checks }),
      )

      if (result.exitCode) throw changed()
    },
  )
  await previews().updateOne({ ...scope, _id: operationId }, { $set: { appliedAt: new Date() } })

  return { ok: true }
}
