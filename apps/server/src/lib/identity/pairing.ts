import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { generateOpaqueToken, hashToken } from '@/lib/oauth/tokens'
import { withRedis } from '@/lib/redis'

export const PAIRING_TTL_S = 120

type Store = {
  set: (key: string, value: string, ttlSeconds: number) => Promise<void>
  get: (key: string) => Promise<string | null>
  /** Reads and deletes in one step, so two phones cannot both win. */
  take: (key: string) => Promise<string | null>
}
type Status = { userId: string; device?: string }

const secretKey = (secret: string) => `mobile-pairing:secret:${hashToken(secret)}`
const statusKey = (id: string) => `mobile-pairing:status:${id}`

export function createPairings(store: Store) {
  return {
    async create(userId: string) {
      const id = randomUUID()
      const secret = generateOpaqueToken()

      await store.set(statusKey(id), JSON.stringify({ userId } satisfies Status), PAIRING_TTL_S)
      await store.set(secretKey(secret), JSON.stringify({ id, userId }), PAIRING_TTL_S)

      return { id, secret, expiresAt: new Date(Date.now() + PAIRING_TTL_S * 1000) }
    },
    /** Whose phone this is, or null when the secret is wrong, old or used. */
    async redeem(secret: string, device: string): Promise<string | null> {
      const raw = await store.take(secretKey(secret))

      if (!raw) return null
      const { id, userId } = JSON.parse(raw) as { id: string; userId: string }

      await store.set(
        statusKey(id),
        JSON.stringify({ userId, device } satisfies Status),
        PAIRING_TTL_S,
      )

      return userId
    },
    async status(userId: string, id: string) {
      const raw = await store.get(statusKey(id))
      const status = raw ? (JSON.parse(raw) as Status) : null

      if (status?.userId !== userId) return { status: 'expired' as const }

      return status.device
        ? { status: 'connected' as const, device: status.device }
        : { status: 'waiting' as const }
    },
  }
}

function unavailable(): never {
  throw new AppError(503, 'pairing_unavailable', 'Pairing is not available right now.')
}

export const pairings = createPairings({
  set: async (key, value, ttl) => {
    if ((await withRedis((redis) => redis.set(key, value, 'EX', ttl))) !== 'OK') unavailable()
  },
  get: (key) => withRedis((redis) => redis.get(key)),
  take: (key) => withRedis((redis) => redis.getdel(key)),
})
