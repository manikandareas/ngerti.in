import { Hono } from 'hono'
import { z } from 'zod'
import { config } from '@/config'
import { credentialSource, getConversationBySessionId } from '@/lib/agent/db'
import { executeDraft } from '@/lib/agent/proactive-drafts'
import { assertProactiveMaySend } from '@/lib/agent/proactive-send'
import { boundTurnStream } from '@/lib/agent/verified-turn'
import { verifyPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { AppError } from '@/lib/errors'
import { getNgertiinUserById, getTeamMembership } from '@/lib/identity'
import { isTokenRevoked } from '@/lib/internal-token/revocation'
import { personalGoogleToken, personalOwnToken } from '@/lib/personal-credentials'
import {
  composioToolProvider,
  composioUserId,
  executeComposioTool,
} from '@/lib/personal-credentials/composio'
import { NAMES } from '@/lib/personal-credentials/exchange'
import { isGoogleProvider, teamGoogleClient } from '@/lib/personal-credentials/google'
import { zv } from '@/lib/validate'
import { personalCredentials } from '@/models'
import type { GoogleProvider } from '@/lib/personal-credentials/google'
import type { PersonalCredentialProvider } from '@/models'

// Mounted under /teams/:teamId for conversation tokens: the agent's handout of a
// member's own grant. It is always the session owner's own, and a teammate's
// message in that session gets none: a shared session may run on someone else's
// runtime, so the grant never leaves its owner's sessions. Every one follows the
// conversation's selection (personalCredentialIds) as connectors do; Google grants are
// also issued by this team's OAuth client (or Composio), GitHub and Linear need
// no team binding.
export const personalCredentialTokenRoutes = new Hono()

/** The conversation token's claims, when its owner is asking and selected `provider`. */
async function ownerClaims(authorization: string, provider: PersonalCredentialProvider) {
  const what = `Your own ${NAMES[provider]} credential`
  const claims = authorization.startsWith('Bearer ')
    ? verifyPreviewMcpToken(authorization.slice('Bearer '.length))
    : null

  if (!claims || (await isTokenRevoked(claims))) {
    throw new AppError(403, 'forbidden', 'Only an agent conversation can use this handout')
  }
  // An exchanged token vends only the credentials it names; a member's own grants are not among them.
  if (claims.lim) {
    throw new AppError(403, 'forbidden', 'This token is limited to other credentials')
  }
  if (claims.hum && claims.sub !== claims.own) {
    throw new AppError(
      403,
      'personal_credential_owner_only',
      `${what} is only available in conversations you own`,
    )
  }
  if (
    !(await getTeamMembership(claims.own, claims.tid)) ||
    (claims.sub !== claims.own && !(await getTeamMembership(claims.sub, claims.tid)))
  )
    throw new AppError(403, 'forbidden', 'Current workspace membership is required.')
  const conversation = await getConversationBySessionId(claims.sid)
  const ids =
    conversation && (await credentialSource(conversation)).credentialAccess?.personalCredentialIds

  // As for connectors, a conversation with no list keeps its reach.
  if (
    conversation?.teamId !== claims.tid ||
    conversation.archivedAt ||
    conversation.userId !== claims.own ||
    (ids && !ids.includes(provider))
  ) {
    throw new AppError(
      403,
      'personal_credential_not_selected',
      `${what} is not selected for this conversation`,
    )
  }

  return {
    ...claims,
    streamId: boundTurnStream(conversation.claudeCodePreviewContext, claims.turn),
  }
}

const notConnected = (name: string) =>
  new AppError(
    404,
    'personal_credential_not_connected',
    `This member has not connected ${name}. They can connect it in Settings → Personal Credentials.`,
  )

const handedOut = (personal: { token: string; expiresAt: Date | null; login: string }) => ({
  token: personal.token,
  expiresAt: personal.expiresAt?.toISOString() ?? null,
  login: personal.login,
})

personalCredentialTokenRoutes.get('/:provider/token', async (c) => {
  const provider = c.req.param('provider')
  const authorization = c.req.header('Authorization') ?? ''

  if (provider === 'github' || provider === 'linear') {
    const claims = await ownerClaims(authorization, provider)
    const personal = await personalOwnToken(claims.own, provider)

    if (!personal) throw notConnected(NAMES[provider])
    // In the shape each skill's setup script already reads for the team handout.
    if (provider === 'linear')
      return c.json({ ...handedOut(personal), accessToken: personal.token })
    const owner = await getNgertiinUserById(claims.own)

    return c.json({
      ...handedOut(personal),
      accountLogin: personal.login,
      actor: { kind: 'personal', login: personal.login },
      commitCoAuthor: owner ? { name: owner.name, email: owner.email } : null,
    })
  }
  if (!isGoogleProvider(provider)) {
    throw new AppError(404, 'not_found', 'Unknown Personal Credential provider')
  }
  const claims = await ownerClaims(authorization, provider)
  // The conversation token is only valid under its own /teams/:teamId.
  const teamId = claims.tid

  if (!config.byos.composio.apiKey && !(await teamGoogleClient(teamId))) {
    throw new AppError(
      409,
      'google_oauth_client_not_configured',
      'This team has not added a Google OAuth client. An administrator can add one in Team settings.',
    )
  }
  if (await composioCredential(claims.own, provider, teamId)) {
    throw new AppError(
      409,
      'personal_credential_via_composio',
      'This member connected through Composio: run Google tools with POST /teams/:teamId/composio/execute',
    )
  }
  const personal = await personalGoogleToken(claims.own, provider, teamId)

  if (!personal) throw notConnected(NAMES[provider])

  return c.json(handedOut(personal))
})

const composioCredential = (userId: string, provider: GoogleProvider, teamId: string) =>
  personalCredentials().findOne({
    userId,
    provider,
    teamId,
    composioAccountId: { $exists: true },
  })

// Mounted under /teams/:teamId for conversation tokens: runs one Gmail or
// Google Drive tool through the session owner's own Composio connection in
// this team. The Composio API key never leaves the backend.
export const composioRoutes = new Hono()

const executeSchema = z
  .object({ tool: z.string().max(100), arguments: z.record(z.string(), z.unknown()).default({}) })
  .strict()

composioRoutes.post('/execute', zv('json', executeSchema), async (c) => {
  const { tool, arguments: args } = c.req.valid('json')
  const provider = composioToolProvider(tool)

  if (!provider) {
    throw new AppError(
      400,
      'tool_not_allowed',
      'Only Gmail, Google Drive and Google Calendar event tools, other than permanent mail deletion, can run here',
    )
  }
  const claims = await ownerClaims(c.req.header('Authorization') ?? '', provider)

  await assertProactiveMaySend(
    { teamId: claims.tid, sessionId: claims.sid, ownerId: claims.own },
    claims.streamId,
    tool,
    claims.sub,
    claims.turn?.key,
  )
  const credential = await composioCredential(claims.own, provider, claims.tid)

  if (!credential?.composioAccountId) {
    throw notConnected(NAMES[provider])
  }

  const connectedAccountId = credential.composioAccountId
  const execute = (slug: string, input: Record<string, unknown>) =>
    executeComposioTool({
      tool: slug,
      connectedAccountId,
      composioUserId: composioUserId(claims.tid, claims.own),
      arguments: input,
    })

  if (tool.toUpperCase() === 'GMAIL_CREATE_EMAIL_DRAFT')
    return c.json(
      (await executeDraft({
        scope: { teamId: claims.tid, sessionId: claims.sid, ownerId: claims.own },
        actorId: claims.sub,
        streamId: claims.streamId,
        turnKey: claims.turn?.key,
        account: connectedAccountId,
        args,
        execute: async (slug, input) => {
          const current = await ownerClaims(c.req.header('Authorization') ?? '', provider)
          const active = await composioCredential(current.own, provider, current.tid)

          if (
            !current.streamId ||
            current.streamId !== claims.streamId ||
            active?.composioAccountId !== connectedAccountId
          )
            throw new AppError(403, 'draft_unavailable', 'The selected account has changed.')

          return execute(slug, input)
        },
      })) as Record<string, unknown>,
    )

  return c.json(await execute(tool, args))
})
