import { Hono } from 'hono'
import { websocket as bunWebSocket } from 'hono/bun'
import { getCookie } from 'hono/cookie'
import { cors } from 'hono/cors'
import { requestId } from 'hono/request-id'
import { trimTrailingSlash } from 'hono/trailing-slash'

import { config } from '@/config'
import openApiDocument from '@/generated/api/openapi.json'
import { errorHandler, notFoundHandler } from '@/lib/errors'
import { redeemDownload } from '@/lib/file-transfer/cloud-links'
import { authenticateToken } from '@/lib/identity'
import { analyticsMiddleware } from '@/middleware/analytics'
import { responseCompression } from '@/middleware/compression'
import { jsonEtag } from '@/middleware/etag'
import { requestLog } from '@/middleware/request-log'
import { otelHono } from '@/otel'
import { adminRoutes } from '@/routes/admin'
import { agent } from '@/routes/agent'
import { botImportRoutes } from '@/routes/agent/routes-bot-imports'
import { agentJournal } from '@/routes/agent-journal'
import { agentSessions } from '@/routes/agent-sessions'
import { agentTriggersRoutes } from '@/routes/agent-triggers'
import { auth } from '@/routes/auth'
import { pairingRoutes } from '@/routes/auth-pairing'
import { avatarsRoutes } from '@/routes/avatars'
import { claudeCodeRuntimeSkills } from '@/routes/claude-code-runtime-skills'
import { cliRoutes } from '@/routes/cli'
import { cliAuthRoutes } from '@/routes/cli-auth'
import { desktopRoutes } from '@/routes/desktop'
import { devInboxRoutes } from '@/routes/dev-inbox'
import { downloadHandoffRateLimitRoutes } from '@/routes/download-handoff-rate-limit'
import { feedbackRoutes } from '@/routes/feedback'
import { health } from '@/routes/health'
import { internalLlmProxyRoutes } from '@/routes/internal-llm-proxy'
import { invitationsRoutes } from '@/routes/invitations'
import { inviteLandingRoutes } from '@/routes/invite-landing'
import { mcp } from '@/routes/mcp'
import { mobileConfigRoute } from '@/routes/mobile-config'
import { oauthRoutes } from '@/routes/oauth'
import { personalCredentialRoutes } from '@/routes/personal-credentials'
import { pushAnswerRoutes } from '@/routes/push-answers'
import { pushRoutes } from '@/routes/push-devices'
import { teamsRoutes } from '@/routes/teams'
import { waitlistRoutes } from '@/routes/waitlist'
import { polarWebhooks } from '@/routes/polar-webhook'
import { webhooksRoutes } from '@/routes/webhooks'
import { composioWebhookRoutes } from '@/routes/composio-webhook'
import { internalWellKnownRoutes, wellKnownRoutes } from '@/routes/well-known'
import { desktopPasskey } from '@/routes/desktop-passkey'
import { sessionCookie, workspaceClient } from '@/routes/workspace-client'
import { workspaceStreams } from '@/routes/workspace-streams'

// Negotiate stateless compression. Only large session frames opt in on send.
// Shared deflaters reset their dictionary between messages on the device tunnel.
export const websocket = {
  ...bunWebSocket,
  perMessageDeflate: { compress: 'shared', decompress: 'shared' } as const,
}

export const app = new Hono()

app.use(trimTrailingSlash())
// Outermost on purpose: compress() drops Content-Length, and otelHono reads
// that header in its finally block for http.response.body.size. Registered
// first, compression runs after otel has recorded the uncompressed size, so
// the metric keeps its meaning and only the wire shrinks.
app.use('*', responseCompression())
app.use('*', requestId())
// otelHono must come right after requestId() so it can stamp the request_id
// on the server span; and before any route handlers / cors so the span
// covers the whole pipeline.
app.use('*', otelHono())
app.use('*', requestLog())
app.use(
  '*',
  cors({
    origin: (origin, c) => {
      if (!config.cloud?.enabled) return '*'
      // Only the two public waitlist routes are available to the marketing site.
      const allowed =
        (c.req.path === '/waitlist' || c.req.path === '/waitlist/visit') &&
        origin === config.auth.wwwOrigin
          ? config.auth.wwwOrigin
          : (config.auth.workspaceOrigin ?? config.auth.publicBaseUrl)

      return origin === allowed ? origin : null
    },
    allowHeaders: [
      'Authorization',
      'Idempotency-Key',
      'Content-Type',
      'X-Atlas-Locale',
      'X-Atlas-Url',
      'X-Atlas-Client',
    ],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  }),
)
// Capture every request as a PostHog `api_request` event. After cors so
// preflights are visible to the skip filter; reads userId/teamId post-next.
app.use('*', analyticsMiddleware)
// Innermost, so request logs, spans and analytics record the 304 that is sent;
// still inside compression, so the tag hashes the uncompressed body.
app.use('*', jsonEtag())

app.get('/openapi.json', (c) => c.json(openApiDocument))
app.get('/cloud-download', (c) => redeemDownload(c.req.raw))
app.get('/_workspace/cloud-download', async (c) => {
  const cookie = getCookie(c, sessionCookie)

  if (!cookie) return c.body(null, 401)
  const actor = await authenticateToken(cookie)

  if (!actor?.sessionId) return c.body(null, 401)

  return redeemDownload(c.req.raw, actor.user.id)
})
app.route('/_workspace/desktop-passkey', desktopPasskey)
app.route('/_workspace/streams/teams/:teamId', workspaceStreams())
app.route(
  '/_workspace',
  workspaceClient((request) => app.fetch(request)),
)
app.route('/health', health)
app.route('/_dev/inbox', devInboxRoutes)
// Public OIDC issuer metadata for AWS BYOS web-identity federation. AWS STS
// fetches these unauthenticated, so they live outside the auth'd route tree.
app.route('/.well-known', wellKnownRoutes)
// The internal issuer's JWKS (conversation tokens), kept apart from the one above.
app.route('/internal/.well-known', internalWellKnownRoutes)
app.route('/auth', cliAuthRoutes)
app.route('/auth/pairings', pairingRoutes)
app.route('/auth', auth)
app.route('/avatars', avatarsRoutes)
// Server-to-server abuse fence for localhost's public email handoff. The route
// authenticates its caller and fails closed when shared Redis is unavailable.
app.route('/internal/download-handoff-rate-limit', downloadHandoffRateLimitRoutes)
app.route('/internal/claude-code-runtime-skills', claudeCodeRuntimeSkills)
app.route('/internal/llm-proxy', internalLlmProxyRoutes)
app.route('/cli', cliRoutes)
app.route('/desktop', desktopRoutes)
app.route('/feedback', feedbackRoutes)
app.route('/waitlist', waitlistRoutes)
app.route('/push', pushAnswerRoutes)
app.route('/push', pushRoutes)
app.route('/mobile', mobileConfigRoute)
app.route('/teams', teamsRoutes)
app.route('/invitations', invitationsRoutes)
app.route('/agent/triggers', agentTriggersRoutes)
app.route('/agent', botImportRoutes)
app.route('/agent', agent)

app.route('/agent-journal', agentJournal)
// Before /webhooks/:triggerId, which would otherwise take it.
app.route('/webhooks/polar', polarWebhooks)
app.route('/webhooks/composio', composioWebhookRoutes)
app.route('/webhooks', webhooksRoutes)
app.route('/agent-sessions', agentSessions)
// MCP (Model Context Protocol) server — lets external MCP clients (Claude Code,
// Codex, …) talk to the Ngertiin Agent. See routes/mcp.ts.
app.route('/mcp', mcp)
// OAuth 2.1 authorization server backing the MCP flow (DCR + PKCE authorize +
// token). Unauthenticated by design — this IS the auth surface. See routes/oauth.ts.
app.route('/oauth', oauthRoutes)
// Team-invitation email landing page (deep-links into the app, download
// fallback). Unauthenticated by design — reached from an email click.
app.route('/invite', inviteLandingRoutes)
app.route('/personal-credentials', personalCredentialRoutes)
app.route('/admin', adminRoutes)

app.notFound(notFoundHandler)
app.onError(errorHandler)
