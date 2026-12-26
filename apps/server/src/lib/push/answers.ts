import { generateOpaqueToken, hashToken } from '@/lib/oauth/tokens'
import { withRedis } from '@/lib/redis'

/** The Bot owns the decision. Its private DM, if any, owns the watch and receives the answer. */
export type DecisionScope = {
  userId: string
  teamId: string
  sessionId: string
  channelId?: string
  kind: 'permission' | 'question'
  id: string
}

export type AnswerGrant = DecisionScope & {
  deviceId: string
  authSessionId: string
  registrationId: string
  expiresAt: number
  expected?: { category: string; version: string }
}

const key = (token: string) => 'push:answer:' + hashToken(token)
export const ANSWER_TTL_SECONDS = 3600

/** Redis is required for an action. Without it a tap still opens the card. */
export const answerTokens = {
  async mint(this: void, grant: AnswerGrant, ttlSeconds: number): Promise<string | null> {
    const ttl = Math.min(
      ANSWER_TTL_SECONDS,
      Math.floor(ttlSeconds),
      Math.floor((grant.expiresAt - Date.now()) / 1000),
    )
    if (!Number.isFinite(ttl) || ttl < 1) return null
    const token = generateOpaqueToken()
    const stored = await withRedis((redis) =>
      redis.set(key(token), JSON.stringify(grant), 'EX', ttl, 'NX'),
    )
    return stored === 'OK' ? token : null
  },
  async take(this: void, token: string): Promise<AnswerGrant | null> {
    const raw = await withRedis((redis) => redis.getdel(key(token)))
    if (!raw) return null
    const grant = JSON.parse(raw) as AnswerGrant
    return grant.expiresAt > Date.now() ? grant : null
  },
}
