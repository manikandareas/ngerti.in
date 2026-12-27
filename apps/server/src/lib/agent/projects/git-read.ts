import { hostCommand } from './native-command'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { quoteProjectArgument as quote, runProjectCommand, inspectProjectRoot } from './host'
import { requireProjectRun, runRepositoryCheckpoint } from './project-run-store'
import { inspectRepository } from './repositories'
import { requireProjectWorkspace } from './workspace-store'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'

import { gitDiffInput, requireGitCheckout, runGit, commitId, git } from './git-checkout'
import { parseGitStatus, parseGitChanges } from './git-status'

const diffFlags = ['--no-ext-diff', '--no-textconv', '--no-color', '-M']

type DiffQuery = z.infer<typeof gitDiffInput>

type Resolved = {
  checkout: TaskCheckout
  command: string[]
  revisions: string[]
  working: boolean
  unborn: boolean
}

async function resolveDiff(
  scope: ProjectScope,
  sessionId: string,
  input: DiffQuery,
): Promise<Resolved> {
  if (input.mode === 'run') {
    if (!input.runId) throw new AppError(400, 'project_run_required', 'Choose a run to review.')
    const row = await requireProjectRun(scope, sessionId, input.runId)
    const checkpoint = runRepositoryCheckpoint(row, input.repository)
    let checkout = checkpoint.checkout
    const workspace =
      checkout.projectId && checkout.workspaceId
        ? await requireProjectWorkspace(scope, checkout.projectId, checkout.workspaceId)
        : null
    const retained = workspace?.retention?.repositories.find((repo) => repo.path === checkout.path)

    if (retained && ['removed', 'partial'].includes(workspace!.retention!.state)) {
      // Historical Git objects live in the same common repository even after the
      // managed checkout is removed. Never use another Task's current checkout.
      if (
        (await inspectRepository(scope, checkout.computer, retained.sourcePath)) !==
        retained.commonDir
      )
        throw new AppError(409, 'project_workspace_changed', 'The historical repository changed.')
      checkout = { ...checkout, path: retained.sourcePath, repositoryRoot: retained.sourcePath }
    } else {
      const actual = await inspectProjectRoot(
        scope,
        checkout.computer.deviceId,
        checkout.path,
        checkout.computer.ownerId,
      )

      if (actual.rootPath !== checkout.path || actual.repositoryRoot !== checkout.repositoryRoot)
        throw new AppError(409, 'project_workspace_changed', 'The run checkout is unavailable.')
      const mapped = checkout.repositories?.find(
        (repo) => repo.relativePath === checkout.selectedRepository,
      )

      if (
        mapped &&
        (await inspectRepository(scope, checkout.computer, mapped.path)) !== mapped.commonDir
      )
        throw new AppError(409, 'project_workspace_changed', 'The run repository changed.')
    }

    return {
      checkout,
      command: ['diff'],
      revisions: [checkpoint.baseline.commit, checkpoint.end.commit],
      working: false,
      unborn: false,
    }
  }
  const { checkout } = await requireGitCheckout(scope, sessionId, input.repository)

  if (input.mode === 'commit') {
    if (!input.commit)
      throw new AppError(400, 'project_commit_required', 'Choose a commit to review.')

    return {
      checkout,
      command: ['diff-tree', '--root', '--no-commit-id', '-r', '--first-parent'],
      revisions: [input.commit],
      working: false,
      unborn: false,
    }
  }
  if (input.mode === 'branch' || input.mode === 'task') {
    const planned =
      checkout.projectId && checkout.workspaceId
        ? await requireProjectWorkspace(scope, checkout.projectId, checkout.workspaceId)
        : undefined
    const ref =
      input.baseRef ??
      (checkout.selectedRepository
        ? checkout.repositories?.find((row) => row.relativePath === checkout.selectedRepository)
            ?.baseCommit
        : planned?.baseCommit)

    // A Task in the project's own folder has no base, so only its uncommitted changes count.
    if (!ref && input.mode === 'task')
      return resolveDiff(scope, sessionId, { ...input, mode: 'working' })
    if (!ref) throw new AppError(400, 'project_base_required', 'Choose a branch or base reference.')
    const base = await runGit(scope, checkout, [
      'rev-parse',
      '--verify',
      '--end-of-options',
      ref + '^{commit}',
    ])
    const baseCommit = base.stdout.trim()

    if (base.exitCode || !commitId.safeParse(baseCommit).success)
      throw new AppError(409, 'project_base_invalid', 'The base reference is unavailable.')
    const merge = await runGit(scope, checkout, ['merge-base', baseCommit, 'HEAD'])
    const mergeBase = merge.stdout.trim()

    if (merge.exitCode || !commitId.safeParse(mergeBase).success)
      throw new AppError(409, 'project_base_invalid', 'There is no common base commit.')

    return {
      checkout,
      command: ['diff'],
      revisions: input.mode === 'task' ? [mergeBase] : [mergeBase, 'HEAD'],
      working: input.mode === 'task',
      unborn: false,
    }
  }
  if (input.mode === 'staged')
    return { checkout, command: ['diff', '--cached'], revisions: [], working: false, unborn: false }
  if (input.mode === 'unstaged')
    return { checkout, command: ['diff'], revisions: [], working: true, unborn: false }
  const head = await runGit(scope, checkout, ['rev-parse', '--verify', 'HEAD'])

  return {
    checkout,
    command: ['diff', ...(head.exitCode ? ['--cached'] : [])],
    revisions: head.exitCode ? [] : ['HEAD'],
    working: true,
    unborn: Boolean(head.exitCode),
  }
}

async function patch(
  scope: ProjectScope,
  checkout: TaskCheckout,
  args: string[],
  noIndex: boolean,
) {
  const shell = `cd -- ${quote(checkout.path)} || exit 1
tmp=$(mktemp "\${TMPDIR:-/tmp}/ngertiin-patch.XXXXXXXX") || exit 1
trap 'rm -f -- "$tmp"' EXIT HUP INT TERM
${git(args)} >"$tmp"
code=$?
[ "$code" -eq 0 ] ${noIndex ? '|| [ "$code" -eq 1 ]' : ''} || exit "$code"
git hash-object --stdin <"$tmp" || exit 1
wc -c <"$tmp" | tr -d ' '
head -c 262144 "$tmp"`
  const result = await runProjectCommand(
    scope,
    checkout.computer,
    hostCommand(checkout.path, shell, 'patch', { args, noIndex }),
  )
  const separator = result.stdout.indexOf('\n')
  const revision = result.stdout.slice(0, separator)
  const newline = result.stdout.indexOf('\n', separator + 1)
  const bytes = Number(result.stdout.slice(separator + 1, newline))

  if (
    result.exitCode !== 0 ||
    !commitId.safeParse(revision).success ||
    newline <= separator + 1 ||
    !Number.isSafeInteger(bytes) ||
    bytes < 0
  )
    throw new AppError(409, 'project_diff_unavailable', 'The patch could not be read.')

  return { revision, patch: result.stdout.slice(newline + 1), truncated: bytes > 262144 }
}

export async function projectGitDiff(scope: ProjectScope, sessionId: string, input: DiffQuery) {
  const { checkout, command, revisions, working, unborn } = await resolveDiff(
    scope,
    sessionId,
    input,
  )
  let untracked: ReturnType<typeof parseGitStatus>['files'] = []

  if (working) {
    const status = await runGit(scope, checkout, [
      'status',
      '--porcelain=v1',
      '-z',
      '--untracked-files=all',
      ...(input.path ? ['--', input.path] : []),
    ])

    if (!status.exitCode)
      untracked = parseGitStatus(status.stdout).files.filter(
        (file) => file.index === '?' || (unborn && file.worktree !== ' '),
      )
  }
  const flags = [
    ...diffFlags,
    ...(input.whitespace ? ['--ignore-all-space'] : []),
    ...(input.path ? ['--full-index', '--unified=' + (input.context ?? '3')] : []),
  ]
  const diff = [...command, ...flags]

  if (input.path) {
    if (working && untracked.some((file) => file.path === input.path))
      return patch(
        scope,
        checkout,
        ['diff', '--no-index', ...flags, '--', '/dev/null', input.path],
        true,
      )

    return patch(
      scope,
      checkout,
      [...diff, ...(input.mode === 'commit' ? ['-p'] : []), ...revisions, '--', input.path],
      false,
    )
  }
  const [names, numbers] = await Promise.all([
    runGit(scope, checkout, [...diff, '--name-status', '-z', ...revisions, '--']),
    runGit(scope, checkout, [...diff, '--numstat', '-z', ...revisions, '--']),
  ])

  if (names.exitCode || numbers.exitCode)
    throw new AppError(409, 'project_diff_unavailable', 'The changes could not be read.')
  const result = parseGitChanges(names.stdout, numbers.stdout)

  if (untracked.length) {
    const paths = new Set(result.files.map((file) => file.path))

    for (const file of untracked) {
      if (paths.has(file.path)) continue
      paths.add(file.path)
      result.files.push({ path: file.path, status: file.index === '?' ? '?' : file.worktree })
    }
  }

  return result
}

export {
  gitRef,
  gitRepositoryInput,
  gitDiffInput,
  requireGitCheckout,
  projectGitStatus,
} from './git-checkout'
export { parseGitStatus, parseGitChanges } from './git-status'
export type { GitChange } from './git-status'
