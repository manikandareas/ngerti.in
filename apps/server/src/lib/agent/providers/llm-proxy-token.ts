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
  ttlSec?: number
}): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const ttl = Math.min(Math.max(30, args.ttlSec ?? DEFAULT_TTL_SEC), MAX_TTL_SEC)
  const claims: LlmProxyTokenClaims = {
    iss: internalTokenIssuer(),
    aud: LLM_PROXY_AUDIENCE,
    jti: randomUUID(),
    runId: args.runId,
    teamId: args.teamId,
    actorId: args.actorId,
    connectionId: args.connectionId,
    ...(args.participants?.length ? { participants: args.participants } : {}),
    ...(args.identity ? { identity: args.identity } : {}),
    ...(args.allowedModels?.length ? { allowedModels: [...args.allowedModels] } : {}),
    iat: now,
    exp: now + ttl,
  }

  const es256 = await signInternalToken(claims)

  return es256 ?? signClaims(claims)
}

export function verifyLlmProxyToken(token: string, nowSec = Math.floor(Date.now() / 1000)): LlmProxyTokenClaims | null {
  if (!token) return null
  const payload = signedPayload(token)

  if (!payload) return null
  const claims = payload as Partial<LlmProxyTokenClaims>

  if (claims.aud !== LLM_PROXY_AUDIENCE) return null
  if (typeof claims.jti !== 'string' || !claims.jti) return null
  if (typeof claims.runId !== 'string' || !claims.runId) return null
  if (typeof claims.teamId !== 'string' || !claims.teamId) return null
  if (typeof claims.actorId !== 'string' || !claims.actorId) return null
  if (typeof claims.connectionId !== 'string' || !claims.connectionId) return null
  if (
    claims.allowedModels !== undefined &&
    (!Array.isArray(claims.allowedModels) ||
      !claims.allowedModels.every((item) => typeof item === 'string' && item.length > 0))
  ) {
    return null
  }
  if (
    claims.identity !== undefined &&
    (typeof claims.identity !== 'string' || !/^[a-f0-9]{64}$/.test(claims.identity))
  )
    return null
  if (
    claims.participants !== undefined &&
    (!Array.isArray(claims.participants) ||
      claims.participants.some((id) => typeof id !== 'string' || !id))
  )
    return null
  if (typeof claims.iat !== 'number' || typeof claims.exp !== 'number') return null
  if (claims.exp <= nowSec) return null

  return claims as LlmProxyTokenClaims
}
