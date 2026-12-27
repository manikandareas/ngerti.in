import { hostCommand } from './native-command'
import { z } from 'zod'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { OPENAB_PROVIDERS } from '@/lib/claude-code-preview/runtime-provider'
import { offeredSessionConfig } from '@/lib/claude-code-preview/session-config-catalog'
import { sessionConfigPickSchema } from '@/lib/claude-code-preview/session-config-options'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import {
  assertHarnessCanUseConnection,
  requireHarnessConnection,
  requireProviderAccess,
} from '../providers'
import { runtimeMatchesProjectComputer } from './computer'
import { workspaceSelection, repositoryPath } from './contracts'
import { runProjectCommand, quoteProjectArgument as quote } from './host'
import { inspectRepository, resolveRepositoryFolders } from './repositories'
import { requireProject } from './store'
import { validateRoot } from './workspaces'
import type { AgentCredentialSelection } from '@/routes/agent/types'
import type { ProjectScope } from './host'
import type { Project } from './store'

const commit = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/)
const choice = z
  .object({
    runtimeId: z.string().min(1).max(500),
    agentRuntime: z.enum(OPENAB_PROVIDERS),
    providerConnectionId: z.string().min(1).max(256).optional(),
    initialSessionConfig: sessionConfigPickSchema.pipe(
      z.object({
        model: z
          .string()
          .min(1)
          .refine((value) => value !== 'default', 'Choose an explicit model.'),
        effort: z.string().optional(),
        fast: z.string().optional(),
      }),
    ),
  })
  .strict()

export const attemptBaseInput = z
  .object({
    projectRevision: z.number().int().positive(),
    selection: workspaceSelection.refine((selection) => selection.mode === 'worktree'),
  })
  .strict()
export const attemptCreateInput = attemptBaseInput
  .extend({
    operationId: z.string().uuid(),
    prompt: z.string().trim().min(1).max(100_000),
    bases: z
      .array(z.object({ repository: repositoryPath.optional(), commit }).strict())
      .min(1)
      .max(8),
    permissionMode: z.enum(['auto', 'bypass']),
    choices: z.array(choice).min(2).max(6),
    credentialAccess: z.record(
      z.string().regex(/^[A-Za-z][A-Za-z0-9]*$/),
      z.array(z.string().max(500)).max(500),
    ),
  })
  .strict()
type Selection = z.infer<typeof choice>
type Attempt = Selection & {
  sessionId: string
  messageId: string
  streamId: string
  error?: string
  preparing?: Date
}
type AttemptGroup = ProjectScope & {
  _id: string
  projectId: string
  projectRevision: number
  rootPath: string
  signature: string
  createdAt: Date
  prompt: string
  credentialAccess: AgentCredentialSelection
  permissionMode: 'auto' | 'bypass'
  bases: z.infer<typeof attemptCreateInput>['bases']
  children: Attempt[]
}
export const groups = () => db().collection<AttemptGroup>('agent_project_attempts')
export const stale = () =>
  new AppError(
    409,
    'project_attempt_changed',
    'The project or base has changed. Review the comparison again.',
  )
export const activeProject = async (scope: ProjectScope, projectId: string, revision: number) => {
  const project = await requireProject(scope, projectId)

  if (project.archivedAt || project.unregisteredAt || project.revision !== revision) throw stale()

  return project
}

export async function comparisonRepositories(scope: ProjectScope, project: Project) {
  if (project.settings.repositoryFolders?.length)
    return resolveRepositoryFolders(project, project.settings.repositoryFolders)
  const root = await validateRoot(project)

  if (root.repositoryRoot !== project.rootPath)
    throw new AppError(409, 'project_git_required', 'Choose a Git project with a committed base.')

  return [
    {
      relativePath: '',
      sourcePath: project.rootPath,
      path: project.rootPath,
      commonDir: await inspectRepository(scope, project.computer, project.rootPath),
    },
  ]
}

export async function attemptBase(
  scope: ProjectScope,
  projectId: string,
  input: z.infer<typeof attemptBaseInput>,
) {
  const project = await activeProject(scope, projectId, input.projectRevision)
  const selection = input.selection

  if (selection.mode !== 'worktree') throw stale()
  const repositories = await comparisonRepositories(scope, project)

  if (
    Object.keys(selection.baseRefs ?? {}).some(
      (path) => !repositories.some((repo) => repo.relativePath === path),
    )
  )
    throw stale()

  return Promise.all(
    repositories.map(async (repo) => {
      const repository = repo.relativePath
      const ref = repository ? selection.baseRefs?.[repository] : selection.baseRef
      const result = await runProjectCommand(
        scope,
        project.computer,
        hostCommand(
          repo.sourcePath,
          'git -C ' +
            quote(repo.sourcePath) +
            ' rev-parse --verify --end-of-options ' +
            quote((ref ?? 'HEAD') + '^{commit}'),
          'git',
          { args: ['rev-parse', '--verify', '--end-of-options', (ref ?? 'HEAD') + '^{commit}'] },
        ),
      )
      const value = commit.safeParse(result.stdout.trim())

      if (result.exitCode || !value.success)
        throw new AppError(
          409,
          'project_base_invalid',
          'The selected branch has no available commit.',
        )

      return { ...(repository ? { repository } : {}), commit: value.data }
    }),
  )
}

export async function verifyChoice(scope: ProjectScope, project: Project, pick: Selection) {
  const { ownerId, teamId } = scope
  const instance = await requireRuntimeInstance(teamId, pick.runtimeId, ownerId)

  if (
    !runtimeMatchesProjectComputer(instance, project.computer) ||
    instance.provider !== pick.agentRuntime ||
    instance.status !== 'active' ||
    instance.notReady
  )
    throw new AppError(
      409,
      'project_attempt_runtime',
      'The selected agent is no longer available on the project computer.',
    )
  requireHarnessConnection(pick.agentRuntime, pick.providerConnectionId)
  if (pick.providerConnectionId) {
    const { connection } = await requireProviderAccess(
      ownerId,
      teamId,
      pick.providerConnectionId,
      'use',
    )

    assertHarnessCanUseConnection(connection, pick.agentRuntime)
  }
  await verifyProjectModel(
    scope,
    pick.runtimeId,
    pick.initialSessionConfig,
    pick.providerConnectionId,
  )
}

// Reject unsupported draft choices before a checkout or an accepted message
// exists. Session creation still rechecks the live catalog after preparation.
export async function verifyProjectModel(
  { teamId, ownerId }: ProjectScope,
  runtimeId: string,
  pick: z.infer<typeof sessionConfigPickSchema>,
  connectionId?: string,
) {
  const { kept } = await offeredSessionConfig(
    (model) => runtimeModelCatalog(teamId, runtimeId, model, ownerId, connectionId),
    pick,
    true,
  )

  if (
    Object.entries(pick).some(
      ([key, value]) =>
        !(key === 'model' && value === 'default') && kept[key as keyof typeof kept] !== value,
    )
  )
    throw new AppError(
      409,
      'project_model_unavailable',
      'Check the selected model and connection. No other model will be used.',
    )
}
