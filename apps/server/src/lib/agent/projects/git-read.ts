import { hasAsciiControl } from './path-characters'
import { gitStateCommand } from './git-state'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { relativeProjectPath, repositoryPath } from './contracts'
import { quoteProjectArgument as quote, runProjectCommand, inspectProjectRoot } from './host'
import { requireTaskCheckout } from './task-binding'
import { requireProjectRun, runRepositoryCheckpoint } from './project-run-store'
import { inspectRepository, selectCheckoutRepository } from './repositories'
import { requireProjectWorkspace } from './workspace-store'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'

export const gitRef = z
  .string()
  .min(1)
  .max(512)
  .refine((ref) => !ref.startsWith('-') && !hasAsciiControl(ref))
const commitId = z.string().regex(/^[a-f0-9]{40,64}$/)

export const gitRepositoryInput = z
  .object({ repository: repositoryPath.optional(), teamId: z.string().optional() })
  .strict()
export const gitDiffInput = z
  .object({
    mode: z.enum(['working', 'staged', 'unstaged', 'run', 'branch', 'commit']),
    runId: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    baseRef: gitRef.optional(),
    commit: commitId.optional(),
    context: z.enum(['3', '12', '40', '100']).optional(),
    whitespace: z.literal('ignore').optional(),
    path: relativeProjectPath.optional(),
    repository: repositoryPath.optional(),
    teamId: z.string().optional(),
  })
  .strict()

export function parseGitStatus(output: string) {
  const fields = output.split('\0')
  const branch = fields[0]?.startsWith('## ') ? fields.shift()!.slice(3) : ''
  const files: { path: string; index: string; worktree: string; oldPath?: string }[] = []

  for (let i = 0; i < fields.length - 1; i++) {
    const field = fields[i]

    if (!field || field.length < 4 || field[2] !== ' ') continue
    const entry: (typeof files)[number] = {
      path: field.slice(3),
      index: field.charAt(0),
      worktree: field.charAt(1),
    }

    if (/[RC]/.test(entry.index + entry.worktree)) entry.oldPath = fields[++i]
    files.push(entry)
  }

  return { branch, files, truncated: Boolean(output && !output.endsWith('\0')) }
}

export type GitChange = {
  path: string
  status: string
  oldPath?: string
  added?: number
  removed?: number
  binary?: boolean
}
export function parseGitChanges(names: string, numbers: string) {
  const fields = names.split('\0')
  const files: GitChange[] = []

  for (let index = 0; index < fields.length - 1;) {
    const status = fields[index++]

    if (!status) break
    const path = fields[index++]

    if (!path) break
    if (/^[RC]/.test(status)) {
      const renamed = fields[index++]

      if (!renamed) break
      files.push({ path: renamed, oldPath: path, status })
    } else files.push({ path, status })
  }
  const byPath = new Map(files.map((file) => [file.path, file]))
  const stats = numbers.split('\0')

  for (let index = 0; index < stats.length - 1;) {
    const field = stats[index++]

    if (!field) break
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(field)

    if (!match) continue
    let path = match[3]

    if (!path) {
      index++ // old path
      path = stats[index++]
    }
    const file = path ? byPath.get(path) : undefined

    if (!file) continue
    if (match[1] === '-' || match[2] === '-') file.binary = true
    else {
      file.added = Number(match[1])
      file.removed = Number(match[2])
    }
  }

  return {
    files,
    truncated: Boolean((names && !names.endsWith('\0')) || (numbers && !numbers.endsWith('\0'))),
  }
}

const git = (args: string[]) => 'git --no-pager --literal-pathspecs ' + args.map(quote).join(' ')
const runGit = (scope: ProjectScope, checkout: TaskCheckout, args: string[]) =>
  runProjectCommand(scope, checkout.computer, 'cd -- ' + quote(checkout.path) + ' && ' + git(args))

export async function requireGitCheckout(
  scope: ProjectScope,
  sessionId: string,
  repository?: string,
) {
  const { checkout: workspace, task } = await requireTaskCheckout(scope, sessionId)
  const checkout = selectCheckoutRepository(workspace, repository)

  if (checkout.repositoryRoot !== checkout.path)
    throw new AppError(
      409,
      'project_git_unavailable',
      'Open a Git repository root to use Git tools.',
    )

  return { checkout, task, workspace }
}

export async function projectGitStatus(
  scope: ProjectScope,
  sessionId: string,
  repository?: string,
) {
  const { checkout: workspace } = await requireTaskCheckout(scope, sessionId)

  if (workspace.repositories?.length && repository === undefined)
    return { available: false as const, repositoryRequired: true as const }
  const checkout = selectCheckoutRepository(workspace, repository)

  if (checkout.repositoryRoot !== checkout.path) return { available: false as const }
  const [status, log, remotes, refs] = await Promise.all([
    runProjectCommand(
      scope,
      checkout.computer,
      'cd -- ' + quote(checkout.path) + ' && ' + gitStateCommand,
    ),
    runGit(scope, checkout, [
      'log',
      '-z',
      '-n',
      '30',
      '--no-show-signature',
      '--format=%H%x00%ct%x00%s',
    ]),
    runGit(scope, checkout, ['remote']),
    runGit(scope, checkout, [
      'for-each-ref',
      '--format=%(refname)%00%(symref)',
      'refs/heads',
      'refs/remotes',
      'refs/tags',
    ]),
  ])
  const revision = status.stdout.slice(0, 64)

  if (status.exitCode || !/^[a-f0-9]{64}$/.test(revision) || status.stdout[64] !== '\n')
    throw new AppError(409, 'project_git_unavailable', 'Git status is unavailable.')
  const history: { commit: string; time: string; title: string }[] = []
  const commits = log.exitCode ? [] : log.stdout.split('\0')

  for (let i = 0; i + 2 < commits.length; i += 3) {
    const [commit, seconds, title] = commits.slice(i, i + 3)

    if (
      !commit ||
      !seconds ||
      title === undefined ||
      !commitId.safeParse(commit).success ||
      !/^\d{1,12}$/.test(seconds)
    )
      break
    history.push({
      commit,
      time: new Date(Number(seconds) * 1000).toISOString(),
      title,
    })
  }
  const references = refs.exitCode
    ? []
    : refs.stdout
        .split('\n')
        .filter(Boolean)
        .map((row) => row.split('\0'))
  const remoteNames = remotes.exitCode ? [] : remotes.stdout.split('\n').filter(Boolean)
  const defaultBranches = remoteNames.flatMap((remote) => {
    const prefix = 'refs/remotes/' + remote + '/'
    const target = references.find(([ref]) => ref === prefix + 'HEAD')?.[1]

    return target?.startsWith(prefix) ? [{ remote, branch: target.slice(prefix.length) }] : []
  })
  const planned =
    checkout.projectId && checkout.workspaceId
      ? await requireProjectWorkspace(scope, checkout.projectId, checkout.workspaceId)
      : undefined

  return {
    available: true as const,
    revision,
    ...parseGitStatus(status.stdout.slice(65)),
    history,
    baseCommit: checkout.selectedRepository
      ? checkout.repositories?.find((row) => row.relativePath === checkout.selectedRepository)
          ?.baseCommit
      : planned?.baseCommit,
    refs: references.map((row) => row[0]!),
    remotes: remoteNames,
    defaultBranches,
  }
}

const diffFlags = ['--no-ext-diff', '--no-textconv', '--no-color', '-M']

type DiffQuery = z.infer<typeof gitDiffInput>

async function resolveDiff(scope: ProjectScope, sessionId: string, input: DiffQuery) {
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
  if (input.mode === 'branch') {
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
      revisions: [mergeBase, 'HEAD'],
      working: false,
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
  const result = await runProjectCommand(scope, checkout.computer, shell)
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

  for (const file of untracked)
    if (!result.files.some((change) => change.path === file.path))
      result.files.push({ path: file.path, status: file.index === '?' ? '?' : file.worktree })

  return result
}
