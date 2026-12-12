import { Hono } from 'hono'

import { agentSubjectId, verifyAgentForActor } from '@/lib/agents/identity'
import { listSelectedCredentials } from '@/lib/claude-code-preview/credential-listing'
import {
  CREDENTIALS_MCP_SURFACE,
  credentialsMcpTools,
} from '@/lib/claude-code-preview/credentials-mcp'
import { scopedPathAllowed, verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { ngertiinToolsMcp } from '@/lib/claude-code-preview/ngertiin-tools-mcp'
import { resolvePreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { AppError, errorHandler, notFoundHandler } from '@/lib/errors'
import { isTokenRevoked } from '@/lib/internal-token/revocation'
import { calledToolName, fail, handleMcpHttpPayload } from '@/lib/mcp/protocol'
import { requireAuth, requireTeamMember } from '@/middleware/auth'
import { requireCloudCredentialRole } from '@/routes/agent-sessions/shared'
import { fileTransfersRoutes } from '@/routes/file-transfers'

import type { AgentRef } from '@/lib/agents/identity'
import type { McpSurface, ToolHandler } from '@/lib/mcp/protocol'
import type { AuthVariables, TeamAuthVariables } from '@/middleware/auth'
import type { AgentVars } from '@/routes/agent-sessions/shared'
import type { FileTransferVariables } from '@/routes/file-transfers'
import type { Context, MiddlewareHandler } from 'hono'

/**
 * Agent-side routes — called from inside the sandbox using NGERTIIN_TOKEN. The
 * session id in the path identifies which agent is calling; we verify that
 * the authenticated user owns that session before honoring the request.
 */
export const agentSessions = new Hono<{ Variables: AgentVars }>()

// This router is also dispatched internally by the ordinary /teams API for a
// conversation principal. Give standalone dispatches the same structured
// errors as the root app instead of Hono's plain-text 500 fallback.
agentSessions.notFound(notFoundHandler)
agentSessions.onError(errorHandler)

function bearerOf(header: string | undefined): string | undefined {
  return header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined
}

// Accept normal session tokens or runtime MCP tokens. A runtime bearer must match
// this path's session/team and pass the conversation-capability gates; never fall
// through into general access or expose a general token to configurable runtimes.
const previewMcpOrSessionAuth: MiddlewareHandler<{ Variables: AuthVariables }> = async (
  c,
  next,
) => {
  const bearer = bearerOf(c.req.header('Authorization'))

  const claims = bearer ? verifyPreviewMcpToken(bearer) : null

  if (!claims) return requireAuth(c, next)
  if (await isTokenRevoked(claims)) {
    throw new AppError(401, 'token_revoked', 'This conversation token has been revoked')
  }
  if (!scopedPathAllowed(c.req.path, claims)) {
    throw new AppError(403, 'forbidden', 'This token is not valid for this path')
  }
  c.set('userId', claims.sub)
  c.set('previewConversationOwnerUserId', claims.own)
  if (claims.turn) c.set('previewTurn', claims.turn)
  if (claims.lim) c.set('previewCredentialLimit', claims.lim)
  await next()
}

agentSessions.use('*', previewMcpOrSessionAuth)

agentSessions.use('/:sessionId/*', async (c, next) => {
  const sessionId = c.req.param('sessionId')

  if (!sessionId) throw new AppError(400, 'invalid_request', 'Missing sessionId')
  if ((c.get('agent') as AgentRef | undefined)?.sessionId === sessionId) return next()
  const userId = c.get('userId')
  const conversationOwnerUserId = c.get('previewConversationOwnerUserId') ?? userId
  const ref = await verifyAgentForActor(userId, conversationOwnerUserId, sessionId)

  if (!ref) throw new AppError(403, 'forbidden', 'Session not found or not owned by caller')
  const credentialLimit = c.get('previewCredentialLimit')

  c.set('agent', credentialLimit ? { ...ref, credentialLimit } : ref)
  await next()
})

const teamScoped = new Hono<{ Variables: AgentVars & TeamAuthVariables }>()

teamScoped.use('*', requireTeamMember())
teamScoped.use('*', requireCloudCredentialRole())

// The Claude Code OpenAB runtime's credentials MCP lists what the
// conversation has selected (live, so mid-conversation changes reflect), then
// fetches each value through the per-provider routes below — same gate, no new
// authorization surface.
teamScoped.get('/selected-credentials', async (c) => {
  const entries = await listSelectedCredentials(c.get('agent'), c.get('teamId'))

  return c.json({ credentials: entries })
})

// The same view as an MCP server (Streamable HTTP, JSON mode) — attached to
// Claude Code preview sessions via ACP `mcpServers`. get_credential dispatches
// back through this router's own vending routes with the caller's bearer, so
// every fetch re-runs the full middleware gate above.
teamScoped.post('/mcp', async (c) => {
  const agent = c.get('agent')
  const teamId = c.get('teamId')
  const authorization = c.req.header('Authorization') ?? ''
  const vend = async (credentialPath: string) => {
    const response = await agentSessions.request(
      `/${agent.sessionId}/teams/${teamId}/${credentialPath}`,
      { headers: { Authorization: authorization } },
    )

    return { status: response.status, body: await response.text() }
  }

  return serveMcp(c, credentialsMcpTools(agent, teamId, vend), CREDENTIALS_MCP_SURFACE)
})

// Ngertiin's native tools (memory, dashboards, diagrams, triggers, …) as a second MCP
// server; their results render as cards through the run-frame bridge.
teamScoped.post('/mcp-tools', async (c) => {
  const agent = c.get('agent')
  const context = await resolvePreviewToolContext({
    userId: agent.userId,
    conversationOwnerUserId: agent.conversationOwnerUserId,
    teamId: c.get('teamId'),
    sessionId: agent.sessionId,
    turn: c.get('previewTurn'),
  })
  const { surface, tools } = await ngertiinToolsMcp(context)

  // Discovery may precede a run. An old bearer cannot execute on its successor.
  return serveMcp(c, context.turnKey ? tools : {}, surface)
})

async function serveMcp(
  c: Context<{ Variables: AgentVars & TeamAuthVariables }>,
  tools: Record<string, ToolHandler>,
  surface: McpSurface,
) {
  let payload: unknown

  try {
    payload = await c.req.json()
  } catch {
    return c.json(fail(null, -32700, 'Parse error'), 400)
  }
  // Every tool is called on the same path, so the access log needs its name.
  c.set('toolName', calledToolName(payload))

  const { status, body } = await handleMcpHttpPayload(payload, tools, surface)

  if (body === null) return c.body(null, status)

  return c.json(body, status)
}

// No server->client SSE stream; JSON-response mode only.
const sseUnsupported = (c: Context) =>
  c.json(fail(null, -32000, 'SSE stream not supported; use POST.'), 405)

teamScoped.get('/mcp', sseUnsupported)
teamScoped.get('/mcp-tools', sseUnsupported)

// File transfer — same handlers as the Desktop team-scoped mount, but tagged
// with the calling session so groups are conversation-scoped.
const fileTransferScoped = new Hono<{ Variables: AgentVars & FileTransferVariables }>()

fileTransferScoped.use('*', async (c, next) => {
  c.set('transferSessionId', c.get('agent').sessionId)
  await next()
})
fileTransferScoped.route('/', fileTransfersRoutes)
teamScoped.route('/file-transfers', fileTransferScoped)

agentSessions.route('/:sessionId/teams/:teamId', teamScoped)

// Lightweight identity check — handy for sandbox bootstrap scripts.
agentSessions.get('/:sessionId', (c) => {
  const agent = c.get('agent')

  return c.json({
    sessionId: agent.sessionId,
    userId: agent.userId,
    subjectId: agentSubjectId(agent),
  })
})
