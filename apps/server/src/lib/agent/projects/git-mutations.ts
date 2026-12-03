import { z } from 'zod'
import { AppError } from '@/lib/errors'
import { runCheckoutMutation } from './checkout-mutation'
import { assertNoProjectTerminals } from './terminal-activity'
import { gitRef, requireGitCheckout } from './git-read'
import { relativeProjectPath, repositoryPath, expectedWorkspaceInput } from './contracts'
const repository = repositoryPath.optional()
const expectedWorkspace = expectedWorkspaceInput.optional()
import { quoteProjectArgument as quote } from './host'
import type { ProjectScope } from './host'
import { assertExpectedWorkspace } from './task-binding'
import type { TaskCheckout } from './task-binding'

const operationId = z.string().uuid()
const paths = z.array(relativeProjectPath).min(1).max(100)
const branch = gitRef.refine((ref) => !ref.startsWith('refs/') && !ref.includes('@{'))
const remote = z
  .string()
  .min(1)
  .max(256)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_.\/-]*$/)
export const gitMutationInput = z.discriminatedUnion('action', [
  z
    .object({ action: z.literal('stage'), operationId, repository, expectedWorkspace, paths })
    .strict(),
  z
    .object({ action: z.literal('unstage'), operationId, repository, expectedWorkspace, paths })
    .strict(),
  z
    .object({
      action: z.literal('commit'),
      operationId,
      repository,
      expectedWorkspace,
      message: z.string().trim().min(1).max(5000),
    })
    .strict(),
  z
    .object({ action: z.literal('switch'), operationId, repository, expectedWorkspace, branch })
    .strict(),
  z
    .object({ action: z.literal('push'), operationId, repository, expectedWorkspace, remote })
    .strict(),
  z
    .object({ action: z.literal('pull'), operationId, repository, expectedWorkspace, remote })
    .strict(),
])
type Mutation = z.infer<typeof gitMutationInput>

const clean =
  'status=$(git status --porcelain=v1 --untracked-files=all) || exit 1; [ -z "$status" ] || exit 17'
function mutationCommand(checkout: TaskCheckout, input: Mutation) {
  const prefix = 'cd -- ' + quote(checkout.path) + ' || exit 1; export GIT_TERMINAL_PROMPT=0; '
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
    case 'commit':
      return prefix + git + 'commit -m ' + quote(input.message)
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
    case 'push':
    case 'pull': {
      const target =
        'git remote get-url ' +
        quote(input.remote) +
        ' >/dev/null || exit 18; branch=$(git symbolic-ref --short HEAD) || exit 18; '
      return (
        prefix +
        target +
        (input.action === 'push'
          ? git +
            '-c push.followTags=false push --porcelain ' +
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
      },
    )
    return { ok: true, operationId: input.operationId }
  } catch (error) {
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
  }
}
