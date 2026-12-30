import { hostCommand } from './native-command'
import { hasAsciiControl } from './path-characters'
import { gitStateCommand } from './git-state'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { relativeProjectPath, repositoryPath } from './contracts'
import { quoteProjectArgument as quote, runProjectCommand } from './host'
import { requireTaskCheckout } from './task-binding'
import { selectCheckoutRepository } from './repositories'
import { requireProjectWorkspace } from './workspace-store'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'

import { parseGitStatus } from './git-status'

export const gitRef = z
  .string()
  .min(1)
  .max(512)
  .refine((ref) => !ref.startsWith('-') && !hasAsciiControl(ref))
export const commitId = z.string().regex(/^[a-f0-9]{40,64}$/)

export const gitRepositoryInput = z
  .object({ repository: repositoryPath.optional(), teamId: z.string().optional() })
  .strict()
export const gitDiffInput = z
  .object({
    // `task`: everything since the Task's base, whether it is committed or not.
    mode: z.enum(['working', 'staged', 'unstaged', 'run', 'branch', 'commit', 'task']),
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

export const git = (args: string[]) =>
  'git --no-pager --literal-pathspecs ' + args.map(quote).join(' ')
export const runGit = (scope: ProjectScope, checkout: TaskCheckout, args: string[]) =>
  runProjectCommand(
    scope,
    checkout.computer,
    hostCommand(checkout.path, 'cd -- ' + quote(checkout.path) + ' && ' + git(args), 'git', {
      args,
    }),
  )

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

// Only the read endpoint can join an in-flight snapshot. Mutations always run guardGitState.
const statusReads = new Map<string, ReturnType<typeof readGitStatus>>()
const statusKey = (scope: ProjectScope, checkout: TaskCheckout) =>
  JSON.stringify([
    scope.teamId,
    scope.ownerId,
    checkout.sessionId,
    checkout.runtimeId,
    checkout.computer.ownerId,
    checkout.computer.deviceId,
    checkout.projectId,
    checkout.workspaceId,
    checkout.selectedRepository,
    checkout.path,
  ])

export function invalidateGitStatus(scope: ProjectScope, checkout: TaskCheckout) {
  statusReads.delete(statusKey(scope, checkout))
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
  const key = statusKey(scope, checkout)
  const pending = statusReads.get(key)

  if (pending) return pending
  const read = readGitStatus(scope, checkout)

  statusReads.set(key, read)
  try {
    return await read
  } finally {
    if (statusReads.get(key) === read) statusReads.delete(key)
  }
}

async function readGitStatus(scope: ProjectScope, checkout: TaskCheckout) {
  const [status, log, remotes, refs] = await Promise.all([
    runProjectCommand(
      scope,
      checkout.computer,
      hostCommand(
        checkout.path,
        'cd -- ' + quote(checkout.path) + ' && ' + gitStateCommand,
        'state',
      ),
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
