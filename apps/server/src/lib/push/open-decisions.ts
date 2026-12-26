import { redisEnabled, withRedis } from '@/lib/redis'
import { ANSWER_TTL_SECONDS } from './answers'

import type { DecisionScope } from './answers'

/** Only routing information survives an alert, never its action token or content. */
export type OpenAlert = DecisionScope & { registrationIds: string[]; expiresAt?: number }
export type OpenAlerts = {
  add: (alert: OpenAlert) => Promise<void>
  list: (sessionId: string) => Promise<OpenAlert[]>
  take: (alert: OpenAlert) => Promise<boolean>
}

const key = (sessionId: string) => 'push:open:' + sessionId

/** No Redis means one server and no action buttons. The phone still needs replacements. */
export function localAlerts(now = Date.now): OpenAlerts {
  const entries = new Map<string, number>()
  return {
    async add(alert) {
      const at = now()
      for (const [raw, until] of entries) if (until <= at) entries.delete(raw)
      entries.set(JSON.stringify(alert), at + ANSWER_TTL_SECONDS * 1000)
    },
    async list(sessionId) {
      const found: OpenAlert[] = []
      for (const [raw, until] of entries) {
        if (until <= now()) {
          entries.delete(raw)
          continue
        }
        const alert = JSON.parse(raw) as OpenAlert
        if (alert.sessionId === sessionId) found.push(alert)
      }
      return found
    },
    async take(alert) {
      return entries.delete(JSON.stringify(alert))
    },
  }
}

const shared: OpenAlerts = {
  async add(alert) {
    const name = key(alert.sessionId)
    await withRedis((redis) =>
      redis.multi().sadd(name, JSON.stringify(alert)).expire(name, ANSWER_TTL_SECONDS).exec(),
    )
  },
  async list(sessionId) {
    const values = await withRedis((redis) => redis.smembers(key(sessionId)))
    return (values ?? []).map((raw) => JSON.parse(raw) as OpenAlert)
  },
  async take(alert) {
    // The web answer, runtime snapshot and timer can all race on different replicas.
    return (
      (await withRedis((redis) => redis.srem(key(alert.sessionId), JSON.stringify(alert)))) === 1
    )
  },
}

export function openAlerts(): OpenAlerts {
  return redisEnabled() ? shared : localAlerts()
}
