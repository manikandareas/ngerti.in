import {
  codeTaskQuery,
  codeTasks,
  codeSendInput,
  prepareCodeCommand,
} from '@/lib/agent/projects/code-commands'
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
import { cancelBackgroundProjectOperation, operationStatus } from '@/lib/agent/projects/operations'
import { projectCheckoutOptions } from '@/lib/agent/projects/workspaces'
import {
  organizeProjectTask,
  organizeProjectTaskInput,
} from '@/lib/agent/projects/task-organization'
import { discoverRepositoryFolders } from '@/lib/agent/projects/repositories'
import { indexProject } from '@/lib/agent/projects/files'
import { requireProjectWorkspace } from '@/lib/agent/projects/workspaces'
import { agentConversations } from '@/lib/agent/db/shared'
import { requireTaskCheckout } from '@/lib/agent/projects/task-binding'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'
import { agent } from './router'
import { params, projectScope, taskParams, operationParams } from './project-scope'

import './routes-project-attempts'
import './routes-project-history'
import './routes-project-tools'
import './routes-project-git'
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

agent.get('/projects/tasks', zv('query', codeTaskQuery), async (c) =>
  c.json(await codeTasks(await projectScope(c), c.req.valid('query'))),
)
agent.post('/projects/send', zv('json', codeSendInput), async (c) => {
  const { postAgentChat } = await import('./routes-chat-post')
  const body = await prepareCodeCommand(await projectScope(c), c.req.valid('json'))

  return postAgentChat(c, body)
})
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
agent.get('/projects/:projectId/bots', zv('param', params), async (c) => {
  const { projectBots } = await import('@/lib/agent/projects/task-bots')

  c.header('Cache-Control', 'private, no-store')

  return c.json(await projectBots(await projectScope(c), c.req.valid('param').projectId))
})
agent.get('/projects/:projectId/files', zv('param', params), async (c) =>
  c.json(
    await indexProject(await requireProject(await projectScope(c), c.req.valid('param').projectId)),
  ),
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
