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
import { listProjectRuns } from '@/lib/agent/projects/project-runs'
import { gitMutationInput, mutateProjectGit } from '@/lib/agent/projects/git-mutations'
import { zv } from '@/lib/validate'
import { agent } from './router'
import { projectScope, taskParams } from './project-scope'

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
agent.get(
  '/conversations/:sessionId/project-workspace/runs',
  zv('param', taskParams),
  zv('query', gitDiffInput.pick({ runId: true, teamId: true })),
  async (c) =>
    c.json(
      await listProjectRuns(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('query').runId,
      ),
    ),
)
