import { z } from 'zod'

import {
  browseProjectFoldersInput,
  createProjectInput,
  projectId,
  provisionProjectInput,
  repairProjectInput,
  unregisterProjectInput,
  updateProjectInput,
} from '@/lib/agent/projects/contracts'
import {
  createProject,
  listProjects,
  projectView,
  requireProject,
  repairProject,
  unregisterProject,
  updateProject,
} from '@/lib/agent/projects/store'
import { browseProjectFolders, provisionProject } from '@/lib/agent/projects/provision'
import {
  cancelBackgroundProjectOperation,
  operationStatus,
  reconcileProjectOperation,
} from '@/lib/agent/projects/operations'
import { cancelTaskProjectPreparation } from '@/lib/agent/projects/preparation'
import {
  releaseConfirmedMutationLease,
  workspaceMutationStatus,
} from '@/lib/agent/projects/checkout-leases'
import {
  projectCheckoutOptions,
  retryFailedSetup,
  workspacePreparationStatus,
} from '@/lib/agent/projects/workspaces'
import {
  organizeProjectTask,
  organizeProjectTaskInput,
} from '@/lib/agent/projects/task-organization'
import {
  gitDiffInput,
  gitRepositoryInput,
  projectGitDiff,
  projectGitStatus,
} from '@/lib/agent/projects/git-read'
import {
  createProjectPull,
  inspectProjectPull,
  linkProjectPull,
  lookupProjectPulls,
  projectPullContext,
  reconcileProjectPull,
  reconcilePullInput,
  settleProjectPull,
} from '@/lib/agent/projects/pulls'
import {
  pullSelectionInput,
  pullCreateInput,
  pullNumberInput,
  pullSettleInput,
} from '@/lib/agent/projects/pull-provider'
import {
  workspaceRetention,
  previewWorkspaceRetention,
  changeWorkspaceRetention,
  retentionInput,
} from '@/lib/agent/projects/retention'
import { listProjectRuns } from '@/lib/agent/projects/project-runs'
import { discoverRepositoryFolders } from '@/lib/agent/projects/repositories'
import { requireProjectWorkspace } from '@/lib/agent/projects/workspaces'
import { agentConversations } from '@/lib/agent/db/shared'
import { requireTaskCheckout } from '@/lib/agent/projects/task-binding'
import { createProjectFork, projectForkInput } from '@/lib/agent/projects/forks'
import {
  listProjectRestores,
  previewProjectRestore,
  restorePreviewInput,
  restoreProjectCheckpoint,
  restoreInput,
} from '@/lib/agent/projects/restores'
import { runProjectAction, runProjectActionInput } from '@/lib/agent/projects/actions'
import { promoteScratchTask, promoteScratchInput } from '@/lib/agent/projects/scratch'
import {
  previewProjectConfig,
  importProjectConfig,
  importProjectConfigInput,
} from '@/lib/agent/projects/project-config'
import { gitMutationInput, mutateProjectGit } from '@/lib/agent/projects/git-mutations'
import {
  browseWorkspace,
  browseWorkspaceInput,
  readWorkspaceFile,
  readWorkspaceFileInput,
  searchWorkspace,
  searchWorkspaceInput,
  writeWorkspaceFile,
  writeWorkspaceFileInput,
  workspaceAttachment,
  workspaceAttachmentInput,
  importWorkspaceAttachment,
  importWorkspaceAttachmentInput,
} from '@/lib/agent/projects/files'
import { AppError } from '@/lib/errors'
import { tokenTeamScope } from '@/lib/identity/token-team-scope'
import { zv } from '@/lib/validate'

import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

async function projectScope(c: Context<{ Variables: AuthVariables }>) {
  if (tokenTeamScope())
    throw new AppError(
      403,
      'project_account_required',
      'Project management requires an account session.',
    )
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  if (!teamId) throw new AppError(400, 'team_required', 'Choose a Team to open its projects.')
  return { teamId, ownerId: c.get('userId') }
}

const params = z.object({ projectId })
agent.get('/projects/:projectId/config', zv('param', params), async (c) =>
  c.json(await previewProjectConfig(await projectScope(c), c.req.valid('param').projectId)),
)
agent.post(
  '/projects/:projectId/config',
  zv('param', params),
  zv('json', importProjectConfigInput),
  async (c) =>
    c.json(
      await importProjectConfig(
        await projectScope(c),
        c.req.valid('param').projectId,
        c.req.valid('json'),
      ),
    ),
)
const taskParams = z.object({ sessionId: z.string().min(1).max(200) })
agent.get(
  '/conversations/:sessionId/project-workspace/retention',
  zv('param', taskParams),
  async (c) =>
    c.json(await workspaceRetention(await projectScope(c), c.req.valid('param').sessionId)),
)
agent.get(
  '/conversations/:sessionId/project-workspace/retention-preview',
  zv('param', taskParams),
  async (c) =>
    c.json(await previewWorkspaceRetention(await projectScope(c), c.req.valid('param').sessionId)),
)
agent.post(
  '/conversations/:sessionId/project-workspace/retention',
  zv('param', taskParams),
  zv('json', retentionInput),
  async (c) =>
    c.json(
      await changeWorkspaceRetention(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)

agent.post(
  '/conversations/:sessionId/project-workspace/fork',
  zv('param', taskParams),
  zv('json', projectForkInput),
  async (c) =>
    c.json(
      await createProjectFork(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.get(
  '/conversations/:sessionId/project-workspace/restores',
  zv('param', taskParams),
  async (c) =>
    c.json(await listProjectRestores(await projectScope(c), c.req.valid('param').sessionId)),
)
agent.post(
  '/conversations/:sessionId/project-workspace/restore-preview',
  zv('param', taskParams),
  zv('json', restorePreviewInput),
  async (c) =>
    c.json(
      await previewProjectRestore(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/restore',
  zv('param', taskParams),
  zv('json', restoreInput),
  async (c) =>
    c.json(
      await restoreProjectCheckpoint(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json').restoreId,
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/promote',
  zv('param', taskParams),
  zv('json', promoteScratchInput),
  async (c) =>
    c.json(
      await promoteScratchTask(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
const operationParams = z.object({ operationId: projectId.or(z.string().regex(/^[a-f0-9]{64}$/)) })
agent.get(
  '/conversations/:sessionId/project-workspace/preparation',
  zv('param', taskParams),
  async (c) =>
    c.json(await workspacePreparationStatus(await projectScope(c), c.req.valid('param').sessionId)),
)
agent.post(
  '/conversations/:sessionId/project-workspace/retry-preparation',
  zv('param', taskParams),
  async (c) =>
    c.json(await retryFailedSetup(await projectScope(c), c.req.valid('param').sessionId)),
)
agent.post(
  '/conversations/:sessionId/project-workspace/cancel-preparation',
  zv('param', taskParams),
  async (c) =>
    c.json(
      await cancelTaskProjectPreparation(await projectScope(c), c.req.valid('param').sessionId),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/action',
  zv('param', taskParams),
  zv('json', runProjectActionInput),
  async (c) =>
    c.json(
      await runProjectAction(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.get(
  '/conversations/:sessionId/project-workspace/operation',
  zv('param', taskParams),
  async (c) =>
    c.json(await workspaceMutationStatus(await projectScope(c), c.req.valid('param').sessionId)),
)
agent.post(
  '/projects/operations/:operationId/reconcile',
  zv('param', operationParams),
  async (c) => {
    const scope = await projectScope(c)
    const operation = await reconcileProjectOperation(scope, c.req.valid('param').operationId)
    if (operation.status === 'succeeded' || operation.status === 'failed')
      await releaseConfirmedMutationLease(scope, operation.operationId)
    return c.json(operation)
  },
)

agent.get(
  '/conversations/:sessionId/project-workspace/files',
  zv('param', taskParams),
  zv('query', browseWorkspaceInput),
  async (c) =>
    c.json(
      await browseWorkspace(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('query').path,
        c.req.valid('query').expectedWorkspace,
      ),
    ),
)
agent.get(
  '/conversations/:sessionId/project-workspace/attachment',
  zv('param', taskParams),
  zv('query', workspaceAttachmentInput),
  async (c) =>
    c.json(
      await workspaceAttachment(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('query'),
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/attachment',
  zv('param', taskParams),
  zv('json', importWorkspaceAttachmentInput),
  async (c) => {
    const result = await importWorkspaceAttachment(
      await projectScope(c),
      c.req.valid('param').sessionId,
      c.req.valid('json'),
    )
    return c.json(result, 'pending' in result ? 202 : 200)
  },
)
agent.get(
  '/conversations/:sessionId/project-workspace/file',
  zv('param', taskParams),
  zv('query', readWorkspaceFileInput),
  async (c) =>
    c.json(
      await readWorkspaceFile(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('query').path,
        c.req.valid('query').expectedWorkspace,
      ),
    ),
)
agent.get(
  '/conversations/:sessionId/project-workspace/search',
  zv('param', taskParams),
  zv('query', searchWorkspaceInput),
  async (c) =>
    c.json(
      await searchWorkspace(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('query').query,
        c.req.valid('query').expectedWorkspace,
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/file',
  zv('param', taskParams),
  zv('json', writeWorkspaceFileInput),
  async (c) =>
    c.json(
      await writeWorkspaceFile(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)

agent.get(
  '/conversations/:sessionId/project-workspace/pulls',
  zv('param', taskParams),
  zv('query', gitRepositoryInput),
  async (c) =>
    c.json(
      await projectPullContext(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('query').repository,
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/pulls/lookup',
  zv('param', taskParams),
  zv('json', pullSelectionInput),
  async (c) =>
    c.json(
      await lookupProjectPulls(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/pulls/inspect',
  zv('param', taskParams),
  zv('json', pullNumberInput),
  async (c) =>
    c.json(
      await inspectProjectPull(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/pulls/link',
  zv('param', taskParams),
  zv('json', pullNumberInput),
  async (c) =>
    c.json(
      await linkProjectPull(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/pulls/create',
  zv('param', taskParams),
  zv('json', pullCreateInput),
  async (c) =>
    c.json(
      await createProjectPull(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/pulls/reconcile',
  zv('param', taskParams),
  zv('json', reconcilePullInput),
  async (c) =>
    c.json(
      await reconcileProjectPull(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json').operationId,
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/pulls/settle',
  zv('param', taskParams),
  zv('json', pullSettleInput),
  async (c) =>
    c.json(
      await settleProjectPull(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/git',
  zv('param', taskParams),
  zv('json', gitMutationInput),
  async (c) =>
    c.json(
      await mutateProjectGit(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)

agent.get(
  '/conversations/:sessionId/project-workspace/git',
  zv('param', taskParams),
  zv('query', gitRepositoryInput),
  async (c) =>
    c.json(
      await projectGitStatus(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('query').repository,
      ),
    ),
)
agent.get(
  '/conversations/:sessionId/project-workspace/diff',
  zv('param', taskParams),
  zv('query', gitDiffInput),
  async (c) =>
    c.json(
      await projectGitDiff(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('query'),
      ),
    ),
)
agent.get('/conversations/:sessionId/project-workspace/runs', zv('param', taskParams), async (c) =>
  c.json(await listProjectRuns(await projectScope(c), c.req.valid('param').sessionId)),
)

agent.patch(
  '/conversations/:sessionId/project-organization',
  zv('param', z.object({ sessionId: z.string().min(1).max(200) })),
  zv('json', organizeProjectTaskInput),
  async (c) =>
    c.json(
      await organizeProjectTask(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)

agent.get('/projects', async (c) => c.json(await listProjects(await projectScope(c))))
agent.post('/projects', zv('json', createProjectInput), async (c) =>
  c.json(await createProject(await projectScope(c), c.req.valid('json')), 201),
)
agent.get('/projects/folders', zv('query', browseProjectFoldersInput), async (c) =>
  c.json(await browseProjectFolders(await projectScope(c), c.req.valid('query'))),
)
agent.post('/projects/provision', zv('json', provisionProjectInput), async (c) => {
  const result = await provisionProject(await projectScope(c), c.req.valid('json'))
  return c.json(result, 'pending' in result ? 202 : 201)
})
agent.post('/projects/operations/:operationId/cancel', zv('param', operationParams), async (c) => {
  const scope = await projectScope(c),
    id = c.req.valid('param').operationId
  if ((await operationStatus(scope, id)).kind !== 'clone')
    throw new AppError(
      409,
      'project_operation_not_cancellable',
      'Stop workspace preparation from its task.',
    )
  return c.json(await cancelBackgroundProjectOperation(scope, id))
})
agent.get('/projects/operations/:operationId', zv('param', operationParams), async (c) =>
  c.json(await operationStatus(await projectScope(c), c.req.valid('param').operationId)),
)
agent.get('/projects/:projectId', zv('param', params), async (c) =>
  c.json(projectView(await requireProject(await projectScope(c), c.req.valid('param').projectId))),
)
agent.get('/projects/:projectId/repositories', zv('param', params), async (c) =>
  c.json(
    await discoverRepositoryFolders(
      await requireProject(await projectScope(c), c.req.valid('param').projectId),
    ),
  ),
)
agent.get(
  '/conversations/:sessionId/project-workspace/repositories',
  zv('param', taskParams),
  async (c) => {
    const scope = await projectScope(c)
    const sessionId = c.req.valid('param').sessionId
    const task = await agentConversations().findOne({
      sessionId,
      teamId: scope.teamId,
      userId: scope.ownerId,
    })
    const binding = task?.workspace
    if (binding?.projectId && binding.workspaceId) {
      const row = await requireProjectWorkspace(scope, binding.projectId, binding.workspaceId)
      if (row.retention)
        return c.json({
          repositories:
            row.repositories?.map(({ relativePath, path, branch, baseCommit }) => ({
              relativePath,
              path,
              branch,
              baseCommit,
            })) ?? [],
          shared: false,
        })
    }
    const { checkout } = await requireTaskCheckout(scope, sessionId)
    return c.json({
      repositories:
        checkout.repositories?.map((row) => ({
          relativePath: row.relativePath,
          path: row.path,
          branch: row.branch,
          baseCommit: row.baseCommit,
        })) ?? [],
      shared: checkout.repositories?.every((row) => row.path === row.sourcePath),
    })
  },
)
agent.get('/projects/:projectId/checkouts', zv('param', params), async (c) =>
  c.json(await projectCheckoutOptions(await projectScope(c), c.req.valid('param').projectId)),
)
agent.post(
  '/projects/:projectId/repair',
  zv('param', params),
  zv('json', repairProjectInput),
  async (c) =>
    c.json(
      await repairProject(
        await projectScope(c),
        c.req.valid('param').projectId,
        c.req.valid('json'),
      ),
    ),
)
agent.post(
  '/projects/:projectId/unregister',
  zv('param', params),
  zv('json', unregisterProjectInput),
  async (c) =>
    c.json(
      await unregisterProject(
        await projectScope(c),
        c.req.valid('param').projectId,
        c.req.valid('json').expectedRevision,
      ),
    ),
)
agent.patch(
  '/projects/:projectId',
  zv('param', params),
  zv('json', updateProjectInput),
  async (c) =>
    c.json(
      await updateProject(
        await projectScope(c),
        c.req.valid('param').projectId,
        c.req.valid('json'),
      ),
    ),
)
