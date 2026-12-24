import { randomUUID } from 'node:crypto'

import { signClaims, signedPayload } from '@/lib/claude-code-preview/mcp-token'
import { internalTokenIssuer, signInternalToken } from '@/lib/internal-token'

const LLM_PROXY_AUDIENCE = 'ngertiin-llm-proxy'
const DEFAULT_TTL_SEC = 15 * 60
const MAX_TTL_SEC = 60 * 60

export type LlmProxyTokenClaims = {
  iss?: string
  aud: typeof LLM_PROXY_AUDIENCE
  jti: string
  runId: string
  teamId: string
  actorId: string
  connectionId: string
  managed?: { worker: string; generation: number; fence: number }
  participants?: string[]
  identity?: string
  allowedModels?: string[]
  iat: number
  exp: number
}

export async function mintLlmProxyToken(args: {
  runId: string
  teamId: string
  actorId: string
  connectionId: string
  participants?: string[]
  identity?: string
  allowedModels?: string[]
  managed?: NonNullable<LlmProxyTokenClaims['managed']>
  ttlSec?: number
}): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const ttl = Math.min(Math.max(args.managed ? 1 : 30, args.ttlSec ?? DEFAULT_TTL_SEC), MAX_TTL_SEC)
  const claims: LlmProxyTokenClaims = {
    iss: internalTokenIssuer(),
    aud: LLM_PROXY_AUDIENCE,
    jti: randomUUID(),
    runId: args.runId,
    teamId: args.teamId,
    actorId: args.actorId,
    connectionId: args.connectionId,
    ...(args.managed ? { managed: args.managed } : {}),
    ...(args.participants?.length ? { participants: args.participants } : {}),
    ...(args.identity ? { identity: args.identity } : {}),
    ...(args.allowedModels?.length ? { allowedModels: [...args.allowedModels] } : {}),
    iat: now,
    exp: now + ttl,
  }

  const es256 = await signInternalToken(claims)

  return es256 ?? signClaims(claims)
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function optionalNames(value: unknown) {
  return value === undefined || (Array.isArray(value) && value.every(nonempty))
}

function validLease(value: unknown) {
  if (value === undefined) return true

  return (
    value !== null &&
    typeof value === 'object' &&
    'worker' in value &&
    nonempty(value.worker) &&
    'generation' in value &&
    Number.isSafeInteger(value.generation) &&
    'fence' in value &&
    Number.isSafeInteger(value.fence)
  )
}

function validClaims(claims: Record<string, unknown>): claims is LlmProxyTokenClaims {
  const { jti, runId, teamId, actorId, connectionId, identity } = claims

  return (
    claims.aud === LLM_PROXY_AUDIENCE &&
    [jti, runId, teamId, actorId, connectionId].every(nonempty) &&
    optionalNames(claims.allowedModels) &&
    optionalNames(claims.participants) &&
    (identity === undefined || (typeof identity === 'string' && /^[a-f0-9]{64}$/.test(identity))) &&
    validLease(claims.managed) &&
    typeof claims.iat === 'number' &&
    typeof claims.exp === 'number'
  )
}

export function verifyLlmProxyToken(
  token: string,
  nowSec = Math.floor(Date.now() / 1000),
): LlmProxyTokenClaims | null {
  if (!token) return null
  const claims = signedPayload(token)

  return claims && validClaims(claims) && claims.exp > nowSec ? claims : null
}
