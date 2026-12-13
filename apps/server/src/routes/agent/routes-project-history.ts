import {
  githubBrowseInput,
  githubItemInput,
  githubLinkInput,
  githubSettingsInput,
  githubLinks,
  browseGithub,
  configureGithub,
  linkGithub,
} from '@/lib/agent/projects/github-links'
import { githubWriteInput, inspectGithub, publishGithub } from '@/lib/agent/projects/github-review'
import {
  historyPreviewInput,
  historyApplyInput,
  previewHistory,
  applyHistory,
  projectHistory,
} from '@/lib/agent/projects/history'
import { gitRepositoryInput } from '@/lib/agent/projects/git-read'
import {
  workspaceRetention,
  previewWorkspaceRetention,
  changeWorkspaceRetention,
  retentionInput,
} from '@/lib/agent/projects/retention'
import { createProjectFork, projectForkInput } from '@/lib/agent/projects/forks'
import {
  listProjectRestores,
  previewProjectRestore,
  restorePreviewInput,
  restoreProjectCheckpoint,
  restoreInput,
} from '@/lib/agent/projects/restores'
import { promoteScratchTask, promoteScratchInput } from '@/lib/agent/projects/scratch'
import { zv } from '@/lib/validate'
import { agent } from './router'
import { listProjectTerminals } from '@/lib/agent/projects/terminal-activity'
import { projectScope, taskParams } from './project-scope'

agent.get(
  '/conversations/:sessionId/project-workspace/terminals',
  zv('param', taskParams),
  async (c) =>
    c.json(await listProjectTerminals(await projectScope(c), c.req.valid('param').sessionId)),
)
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
  '/conversations/:sessionId/project-workspace/links',
  zv('param', taskParams),
  zv('query', gitRepositoryInput),
  async (c) =>
    c.json(
      await githubLinks(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('query').repository,
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/links/browse',
  zv('param', taskParams),
  zv('json', githubBrowseInput),
  async (c) =>
    c.json(
      await browseGithub(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/links/link',
  zv('param', taskParams),
  zv('json', githubLinkInput),
  async (c) =>
    c.json(
      await linkGithub(await projectScope(c), c.req.valid('param').sessionId, c.req.valid('json')),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/links/configure',
  zv('param', taskParams),
  zv('json', githubSettingsInput),
  async (c) =>
    c.json(
      await configureGithub(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/links/inspect',
  zv('param', taskParams),
  zv('json', githubItemInput),
  async (c) =>
    c.json(
      await inspectGithub(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/links/publish',
  zv('param', taskParams),
  zv('json', githubWriteInput),
  async (c) =>
    c.json(
      await publishGithub(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.get(
  '/conversations/:sessionId/project-workspace/history',
  zv('param', taskParams),
  async (c) => c.json(await projectHistory(await projectScope(c), c.req.valid('param').sessionId)),
)
agent.post(
  '/conversations/:sessionId/project-workspace/history-preview',
  zv('param', taskParams),
  zv('json', historyPreviewInput),
  async (c) =>
    c.json(
      await previewHistory(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json'),
      ),
    ),
)
agent.post(
  '/conversations/:sessionId/project-workspace/history-apply',
  zv('param', taskParams),
  zv('json', historyApplyInput),
  async (c) =>
    c.json(
      await applyHistory(
        await projectScope(c),
        c.req.valid('param').sessionId,
        c.req.valid('json').operationId,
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
