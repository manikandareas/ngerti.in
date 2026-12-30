import { windowsRoot } from './project-path'
import { nativeCommand } from './native-command'
import { guardGitState } from './git-state'
import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { runCheckoutMutation } from './checkout-mutation'
import { assertNoProjectTerminals } from './terminal-store'
import { gitRef, invalidateGitStatus, requireGitCheckout } from './git-checkout'
import { relativeProjectPath, repositoryPath, expectedWorkspaceInput } from './contracts'
const repository = repositoryPath.optional()
const expectedWorkspace = expectedWorkspaceInput.optional()

import { quoteProjectArgument as quote } from './host'
import type { ProjectScope } from './host'
import { assertExpectedWorkspace } from './task-binding'
import type { TaskCheckout } from './task-binding'

const expectedRevision = z
  .string()
  .regex(/^[a-f0-9]{64}$/)
  .optional()
const operationId = z.string().uuid()
const paths = z.array(relativeProjectPath).min(1).max(100)
const branch = gitRef.refine((ref) => !ref.startsWith('refs/') && !ref.includes('@{'))
const remote = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_./-]*$/)

export const gitMutationInput = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('stage'),
      operationId,
      repository,
      expectedWorkspace,
      expectedRevision,
      paths,
    })
    .strict(),
  z
    .object({
      action: z.literal('unstage'),
      operationId,
      repository,
      expectedWorkspace,
      expectedRevision,
      paths,
    })
    .strict(),
  z
    .object({
      action: z.literal('commit'),
      operationId,
      repository,
      expectedWorkspace,
      expectedRevision,
      message: z.string().trim().min(1).max(5000),
      // Stage and commit these changes (all changes with `all`) instead of the staged ones.
      paths: paths.optional(),
      all: z.literal(true).optional(),
      // Create and switch to this branch first; uncommitted changes carry over.
      newBranch: branch.optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal('switch'),
      operationId,
      repository,
      expectedWorkspace,
      expectedRevision,
      branch,
    })
    .strict(),
  z
    .object({
      action: z.literal('refresh_default'),
      operationId,
      repository,
      expectedWorkspace,
      expectedRevision,
      remote,
    })
    .strict(),
  z
    .object({
      action: z.literal('fetch'),
      operationId,
      repository,
      expectedWorkspace,
      expectedRevision,
      remote,
    })
    .strict(),
  z
    .object({
      action: z.literal('publish'),
      operationId,
      repository,
      expectedWorkspace,
      expectedRevision,
      remote,
    })
    .strict(),
  z
    .object({
      action: z.literal('push'),
      operationId,
      repository,
      expectedWorkspace,
      expectedRevision,
      remote,
    })
    .strict(),
  z
    .object({
      action: z.literal('pull'),
      operationId,
      repository,
      expectedWorkspace,
      expectedRevision,
      remote,
    })
    .strict(),
])
type Mutation = z.infer<typeof gitMutationInput>

const clean =
  'status=$(git status --porcelain=v1 --untracked-files=all) || exit 1; [ -z "$status" ] || exit 17'

export function mutationCommand(checkout: Pick<TaskCheckout, 'path'>, input: Mutation) {
  if (windowsRoot(checkout.path)) return nativeCommand('mutate', { path: checkout.path, input })
  const prefix =
    'cd -- ' +
    quote(checkout.path) +
    ' || exit 1; export GIT_TERMINAL_PROMPT=0; ' +
    guardGitState(input.expectedRevision)
  const git = 'git --literal-pathspecs -c protocol.ext.allow=never '

  switch (input.action) {
    case 'stage':
      return prefix + git + 'add -- ' + input.paths.map(quote).join(' ')
    case 'unstage':
      return (
        prefix +
        'if git rev-parse --verify HEAD >/dev/null 2>&1; then ' +
        git +
        'restore --staged -- ' +
        input.paths.map(quote).join(' ') +
        '; else ' +
        git +
        'rm --cached -- ' +
        input.paths.map(quote).join(' ') +
        '; fi'
      )
    case 'commit': {
      const create = input.newBranch
        ? 'git check-ref-format --branch ' +
          quote(input.newBranch) +
          ' >/dev/null && ' +
          git +
          'switch --no-guess -c ' +
          quote(input.newBranch) +
          ' && '
        : ''
      const pathspec = input.paths ? ' -- ' + input.paths.map(quote).join(' ') : ''
      const stage = input.paths || input.all ? git + 'add -A' + (pathspec || ' -- .') + ' && ' : ''

      return prefix + create + stage + git + 'commit -m ' + quote(input.message) + pathspec
    }
    case 'switch':
      return (
        prefix +
        clean +
        '; git check-ref-format --branch ' +
        quote(input.branch) +
        ' >/dev/null && ' +
        git +
        'switch --no-guess --no-overwrite-ignore -- ' +
        quote(input.branch)
      )
    case 'refresh_default':
      // Update just the remote-tracking branch and its HEAD. A default-branch
      // refresh must never merge, switch or rewrite a user's local branch.
      return (
        prefix +
        'remote=' +
        quote(input.remote) +
        '; ' +
        'git remote get-url "$remote" >/dev/null 2>&1 || exit 18; ' +
        'git check-ref-format "refs/remotes/$remote/HEAD" || exit 18; ' +
        'ref=$(' +
        git +
        'ls-remote --symref "$remote" HEAD 2>/dev/null | awk \'$1=="ref:" && $3=="HEAD" {print $2; exit}\') || exit 20; ' +
        'case "$ref" in refs/heads/*) branch=${ref#refs/heads/};; *) exit 20;; esac; ' +
        'git check-ref-format "$ref" && test "$branch" != HEAD || exit 20; ' +
        'target="refs/remotes/$remote/$branch"; ' +
        git +
        'fetch --quiet --no-write-fetch-head --no-tags --no-recurse-submodules --refmap= "$remote" "$ref:$target" 2>/dev/null || exit 20; ' +
        'git symbolic-ref "refs/remotes/$remote/HEAD" "$target" || exit 20'
      )
    case 'fetch':
      return (
        prefix +
        'git remote get-url ' +
        quote(input.remote) +
        ' >/dev/null || exit 18; ' +
        git +
        'fetch --no-tags ' +
        quote(input.remote)
      )
    case 'publish':
    case 'push':
    case 'pull': {
      const target =
        'git remote get-url ' +
        quote(input.remote) +
        ' >/dev/null || exit 18; branch=$(git symbolic-ref --short HEAD) || exit 18; '

      return (
        prefix +
        target +
        (input.action === 'push' || input.action === 'publish'
          ? git +
            '-c push.followTags=false push --porcelain ' +
            (input.action === 'publish' ? '--set-upstream ' : '') +
            quote(input.remote) +
            ' "HEAD:refs/heads/$branch"'
          : clean +
            '; ' +
            git +
            'fetch --no-tags ' +
            quote(input.remote) +
            ' "refs/heads/$branch" && ' +
            git +
            'merge --ff-only --no-overwrite-ignore FETCH_HEAD')
      )
    }
  }
}

export async function mutateProjectGit(scope: ProjectScope, sessionId: string, input: Mutation) {
  const { checkout, workspace } = await requireGitCheckout(scope, sessionId, input.repository)

  assertExpectedWorkspace(workspace, input.expectedWorkspace)
  try {
    await runCheckoutMutation(
      scope,
      checkout,
      input.operationId,
      'git_' + input.action,
      JSON.stringify([checkout.path, input]),
      mutationCommand(checkout, input),
      async () => {
        const current = await requireGitCheckout(scope, sessionId, input.repository)

        assertExpectedWorkspace(current.workspace, input.expectedWorkspace ?? workspace)
        assertExpectedWorkspace(current.checkout, checkout)
        if (input.action === 'switch' || input.action === 'pull')
          await assertNoProjectTerminals(checkout)
        if (!input.expectedRevision)
          throw new AppError(
            409,
            'project_git_changed',
            'Refresh your Git status before changing this repository.',
          )
      },
    )

    return { ok: true, operationId: input.operationId }
  } catch (error) {
    if (
      error instanceof AppError &&
      error.code === 'project_operation_failed' &&
      (error.details as { exitCode?: number } | undefined)?.exitCode === 19
    )
      throw new AppError(
        409,
        'project_git_changed',
        'The branch, staging area or files changed. Refresh the changes and review them again.',
      )
    if (
      input.action === 'refresh_default' &&
      error instanceof AppError &&
      error.code === 'project_operation_failed'
    )
      throw new AppError(
        409,
        'project_default_branch_unavailable',
        'Could not refresh the default branch. Check the selected remote, its HEAD and your access.',
      )
    if (
      error instanceof AppError &&
      error.code === 'project_operation_failed' &&
      (error.details as { exitCode?: number } | undefined)?.exitCode === 17
    )
      throw new AppError(
        409,
        'project_checkout_dirty',
        'Commit or preserve your uncommitted changes before switching or pulling.',
      )
    throw error
  } finally {
    invalidateGitStatus(scope, checkout)
  }
}
