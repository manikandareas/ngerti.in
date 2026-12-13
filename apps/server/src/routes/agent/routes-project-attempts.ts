import { applyAttempt, previewAttempt } from '@/lib/agent/projects/attempt-apply'
import { repositoryPath } from '@/lib/agent/projects/contracts'
import {
  attemptBaseInput,
  attemptCreateInput,
  attemptBase,
  createAttempts,
  listAttemptGroups,
  launchAttempt,
} from '@/lib/agent/projects/attempts'
import { normalizeCredentialSelection } from './team-scope'
import { z } from 'zod'
import { projectId } from '@/lib/agent/projects/contracts'
import {
  previewProjectConfig,
  importProjectConfig,
  importProjectConfigInput,
} from '@/lib/agent/projects/project-config'
import { zv } from '@/lib/validate'
import { agent } from './router'
import { params, projectScope } from './project-scope'

const attemptParams = z.object({
  projectId,
  groupId: z.string().uuid(),
  sessionId: z.string().uuid(),
})
const projectParams = attemptParams.pick({ projectId: true })

agent.post(
  '/projects/:projectId/attempts/base',
  zv('param', projectParams),
  zv('json', attemptBaseInput),
  async (c) =>
    c.json(
      await attemptBase(await projectScope(c), c.req.valid('param').projectId, c.req.valid('json')),
    ),
)
agent.get(
  '/projects/:projectId/attempts',
  zv('param', projectParams),
  zv(
    'query',
    z.object({
      groupId: z.string().uuid().optional(),
      sessionId: z.string().min(1).max(200).optional(),
    }),
  ),
  async (c) => {
    const { groupId, sessionId } = c.req.valid('query')

    return c.json(
      await listAttemptGroups(
        await projectScope(c),
        c.req.valid('param').projectId,
        groupId,
        sessionId,
      ),
    )
  },
)
agent.post(
  '/projects/:projectId/attempts',
  zv('param', projectParams),
  zv('json', attemptCreateInput),
  async (c) => {
    const scope = await projectScope(c),
      { projectId } = c.req.valid('param'),
      input = c.req.valid('json')
    const id = await createAttempts(
      scope,
      projectId,
      input,
      normalizeCredentialSelection(input.credentialAccess),
    )

    return c.json((await listAttemptGroups(scope, projectId, id))[0])
  },
)
agent.post(
  '/projects/:projectId/attempts/:groupId/start/:sessionId',
  zv('param', attemptParams),
  async (c) => {
    const { projectId, groupId, sessionId } = c.req.valid('param')
    const { postAgentChat } = await import('./routes-chat-post')

    return c.json(
      await launchAttempt(await projectScope(c), projectId, groupId, sessionId, (body) =>
        postAgentChat(c, body),
      ),
    )
  },
)
const attemptPreviewInput = z.object({ repository: repositoryPath.optional() }).strict()

agent.post(
  '/projects/:projectId/attempts/:groupId/preview/:sessionId',
  zv('param', attemptParams),
  zv('json', attemptPreviewInput),
  async (c) =>
    c.json(
      await previewAttempt(await projectScope(c), {
        ...c.req.valid('param'),
        ...c.req.valid('json'),
      }),
    ),
)
agent.post(
  '/projects/:projectId/attempts/:groupId/apply/:sessionId',
  zv('param', attemptParams),
  zv('json', attemptPreviewInput.extend({ operationId: z.string().uuid() })),
  async (c) => {
    const { operationId, ...input } = c.req.valid('json')

    return c.json(
      await applyAttempt(await projectScope(c), { ...c.req.valid('param'), ...input }, operationId),
    )
  },
)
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
