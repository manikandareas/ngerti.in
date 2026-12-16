import { projectSessionStatus, projectSessionTools } from '@/lib/agent/projects/session-status'
import { expectedWorkspaceInput } from '@/lib/agent/projects/contracts'
import { reconcileProjectOperation } from '@/lib/agent/projects/operations'
import { cancelTaskProjectPreparation } from '@/lib/agent/projects/preparation'
import {
  releaseConfirmedMutationLease,
  workspaceMutationStatus,
} from '@/lib/agent/projects/checkout-leases'
import { retryFailedSetup, workspacePreparationStatus } from '@/lib/agent/projects/workspaces'
import { runProjectAction, runProjectActionInput } from '@/lib/agent/projects/actions'
import {
  browseWorkspace,
  browseWorkspaceInput,
  readWorkspaceFile,
  projectEditor,
  projectEditorInput,
  readWorkspaceFileInput,
  searchWorkspace,
  indexWorkspace,
  searchWorkspaceInput,
  indexWorkspaceInput,
  writeWorkspaceFile,
  writeWorkspaceFileInput,
  workspaceAttachment,
  workspaceAttachmentInput,
  importWorkspaceAttachment,
  importWorkspaceAttachmentInput,
} from '@/lib/agent/projects/files'
import { zv } from '@/lib/validate'
import { agent } from './router'
import { projectScope, taskParams, operationParams } from './project-scope'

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
  '/conversations/:sessionId/project-workspace/tools',
  zv('param', taskParams),
  zv('json', expectedWorkspaceInput),
  async (c) =>
    c.json(
      await projectSessionTools(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/status',
  zv('param', taskParams),
  zv('json', expectedWorkspaceInput),
  async (c) =>
    c.json(
      await projectSessionStatus(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/editor',
  zv('param', taskParams),
  zv('json', projectEditorInput),
  async (c) =>
    c.json(
      await projectEditor(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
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
        c.req.valid('query').preview === '1',
      ),
    ),
)
agent.get(
  '/conversations/:sessionId/project-workspace/index',
  zv('param', taskParams),
  zv('query', indexWorkspaceInput),
  async (c) =>
    c.json(
      await indexWorkspace(
        await projectScope(c),
        c.req.valid('param').sessionId,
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
        c.req.valid('query').content === '1',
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
