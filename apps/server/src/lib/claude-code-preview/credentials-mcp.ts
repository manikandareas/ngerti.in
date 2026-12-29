import { config } from '@/config'

// The Claude Code runtime's credentials MCP surface: list what the
// conversation has selected, then fetch one value. The value fetch is injected
// as `vend` (an internal dispatch to the existing per-provider vending routes)
// so this module carries no authorization logic of its own — the routes' gate
// is the gate.
import { waitPastSessionCutoffs } from '@/lib/internal-token/revocation'

import { listSelectedCredentials } from './credential-listing'
import { mintPreviewMcpToken } from './mcp-token'
import { runtimeBackendUrl } from './runtime-backend-url'
import { mintRuntimeSkillsToken, runtimeSkillsUrl } from './runtime-skills-token'

import type { AcpHttpMcpServer } from './openab-acp-client'

/**
 * The MCP servers attached to one conversation's Claude Code session: the
 * credentials surface and Ngertiin's native tools, both on this backend. The
 * bearer is a short-lived token scoped to exactly this (session, team) mount —
 * never the user's general token, because the runtime endpoint it travels to
 * is team-admin-configurable. Empty when no sandbox-reachable base URL is
 * configured.
 */
// A runtime in this cluster reaches the backend Service directly — the public
// URL sits behind Cloudflare, whose 100s proxy timeout kills chunked decision
// waits and adds a pointless egress round-trip. A runtime elsewhere cannot
// resolve that name at all, so it is handed the public base instead.
export function previewMcpBaseUrl(external?: boolean, backendUrl?: string): string | undefined {
  return backendUrl ?? runtimeBackendUrl(external)
}

// The skill bundle's address and credential ride the session; the runtime runs
// its own sync from them.
function skillSyncEnv(
  teamId: string,
  skillsOwnerId: string | undefined,
  base: string,
  guestActorId?: string,
): Record<string, string> {
  return {
    NGERTIIN_RUNTIME_SKILLS_URL: runtimeSkillsUrl(teamId, undefined, base),
    // Naming a member lets the same sync fetch their personal skills as well.
    NGERTIIN_RUNTIME_SKILLS_TOKEN: mintRuntimeSkillsToken(
      teamId,
      skillsOwnerId,
      Date.now(),
      guestActorId,
    ),
  }
}

export function previewSessionEnv(args: {
  base: string
  token: string
  conversationId: string
  teamId: string
  /** Whose personal skills this turn may load, if anyone's. */
  personalSkillsOf?: string
  guestSkillsActor?: string
  /** Names a HOME other than the owner's: a teammate's own, or the automated turns' one. */
  sessionActor?: string
}): Record<string, string> {
  return {
    ...skillSyncEnv(args.teamId, args.personalSkillsOf, args.base, args.guestSkillsActor),
    // Native skills share the classic setup scripts. Give those scripts the
    // same variable names they already understand, but with the narrowly
    // scoped preview bearer rather than a user's general Ngertiin token.
    NGERTIIN_TOKEN: args.token,
    NGERTIIN_BACKEND_URL: args.base,
    NGERTIIN_WEB_URL: config.auth.workspaceOrigin ?? config.auth.publicBaseUrl,
    NGERTIIN_SESSION_ID: args.conversationId,
    ...(args.sessionActor ? { NGERTIIN_SESSION_ACTOR: args.sessionActor } : {}),
    // Skills address team-scoped routes as /teams/$TEAM/...
    TEAM: args.teamId,
    NGERTIIN_TEAM_ID: args.teamId,
  }
}

// CLIs rank credentials in the environment above the files a connector's setup
// script writes, so ones the runtime already carries (an instabox Vault item, a
// shell export) would beat the connector the conversation selected. Clear them
// for the selected providers only: without a connector, the runtime's own stay.
// Empty reads as unset; an empty AWS_PROFILE does not, so it names the profile
// the aws skill writes.
const CONNECTOR_ENV: Record<string, Record<string, string>> = {
  aws: {
    AWS_ACCESS_KEY_ID: '',
    AWS_SECRET_ACCESS_KEY: '',
    AWS_SESSION_TOKEN: '',
    AWS_PROFILE: 'default',
  },
  github: { GH_TOKEN: '', GITHUB_TOKEN: '' },
}

function connectorEnv(providers: string[]): Record<string, string> {
  return Object.fromEntries(
    providers.flatMap((provider) => Object.entries(CONNECTOR_ENV[provider] ?? {})),
  )
}

// A teammate's own turn runs in their HOME. Everything else, including
// automated turns, acts as the session owner and runs in the owner's.
export function previewSessionActor(
  userId: string,
  conversationOwnerUserId: string,
  humanTurn?: boolean,
): string | undefined {
  return humanTurn && userId !== conversationOwnerUserId ? userId : undefined
}

export type PreviewSessionAccessOptions = {
  turn?: import('./mcp-token').PreviewTurnBinding
  external?: boolean
  backendUrl?: string
  /** The actor sent this turn's message; otherwise the turn acts as the session owner. */
  humanTurn?: boolean
  /** From `ngertiinToolsVersion`; a change makes the runtime respawn an idle agent. */
  toolsVersion?: string
  /** Set for a sub-agent thread: its tokens name the parent as the RFC 8693 actor. */
  parentSessionId?: string
  /** A Bot's own session, which it resumes for weeks. */
  bot?: boolean
  /** A private Pi Bot chat. Only a routing hint, never a grant. */
  botDm?: string
  /** An ordinary non-Code work channel started from a Bot. */
  botWork?: boolean
}

export async function previewSessionAccess(
  conversationId: string,
  teamId: string,
  userId: string,
  conversationOwnerUserId = userId,
  options?: PreviewSessionAccessOptions,
): Promise<{ mcpServers: AcpHttpMcpServer[]; runtimeEnv?: Record<string, string> }> {
  const base = previewMcpBaseUrl(options?.external, options?.backendUrl)

  if (!base || !userId) return { mcpServers: [] }
  const mount = `${base.endsWith('/') ? base.slice(0, -1) : base}/agent-sessions/${conversationId}/teams/${teamId}`

  // Cutoffs only move up, so a token minted in the second the session was
  // archived would stay revoked: mint past it. Best effort, it only costs a turn.
  await waitPastSessionCutoffs([conversationId]).catch(() => {
    // A missed cutoff is still rejected when the session token is used.
  })
  const token = await mintPreviewMcpToken({
    userId,
    conversationOwnerUserId,
    sessionId: conversationId,
    teamId,
    apiOrigin: base,
    humanTurn: options?.humanTurn,
    turn: options?.turn,
    ...(options?.parentSessionId ? { actor: `session:${options.parentSessionId}` } : {}),
  })
  const headers = [{ name: 'Authorization', value: `Bearer ${token}` }]
  const selected = await listSelectedCredentials(
    {
      userId,
      sessionId: conversationId,
      ...(conversationOwnerUserId !== userId ? { conversationOwnerUserId } : {}),
    },
    teamId,
  ).catch(() => [])

  return {
    mcpServers: [
      { name: 'ngertiin-credentials', type: 'http', url: `${mount}/mcp`, headers },
      {
        name: 'ngertiin-tools',
        type: 'http',
        url: options?.toolsVersion
          ? `${mount}/mcp-tools?tools=${options.toolsVersion}`
          : `${mount}/mcp-tools`,
        headers,
      },
    ],
    runtimeEnv: {
      ...connectorEnv(selected.map((entry) => entry.provider)),
      ...previewSessionEnv({
        base,
        token,
        conversationId,
        teamId,
        // Personal skills are delivered only on the conversation owner's own turns. A
        // guest's turn gets none, so nobody's skills are written into a conversation
        // home that belongs to someone else.
        personalSkillsOf: userId === conversationOwnerUserId ? userId : undefined,
        guestSkillsActor:
          config.cloud.enabled && userId !== conversationOwnerUserId ? userId : undefined,
        sessionActor: previewSessionActor(userId, conversationOwnerUserId, options?.humanTurn),
      }),
      ...(options?.bot && options.turn && options.botDm && userId === conversationOwnerUserId
        ? { NGERTIIN_BOT_DM: options.botDm, NGERTIIN_LLM_PROXY_ENCODING: 'gzip-json-v1' }
        : options?.botWork &&
            options.parentSessionId &&
            options.turn &&
            userId === conversationOwnerUserId
          ? { NGERTIIN_BOT_WORK: conversationId, NGERTIIN_LLM_PROXY_ENCODING: 'gzip-json-v1' }
          : {}),
      // A Bot compacts at a 200k window, not the model's full one (its ~57k fixed prompt
      // needs the headroom, #3970), and skips the next-prompt suggestion nobody sees.
      ...(options?.bot
        ? { CLAUDE_CODE_AUTO_COMPACT_WINDOW: '200000', CLAUDE_CODE_ENABLE_PROMPT_SUGGESTION: '0' }
        : {}),
    },
  }
}

export { CREDENTIALS_MCP_SURFACE, credentialsMcpTools } from './credential-tools'
export type { CredentialVend } from './credential-tools'
