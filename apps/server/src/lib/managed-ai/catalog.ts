import { createHash } from 'node:crypto'

import { config } from '@/config'
import { localRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { piProvider } from '@/lib/agent/providers/pi-models'
import { AI_CONSENT_VERSION } from '@/lib/identity/ai-consent'

import type { Seat } from '@/lib/billing/records'

export const managedLimits = {
  input: 128_000,
  output: 16_000,
  credits: 10,
  minutes: 45,
} as const

function hash(...parts: unknown[]) {
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}

export function noticeId(seat: Seat) {
  return hash(seat.teamId, seat.userId, seat.joinedAt)
}

// A platform binding has no row in the editable connection store. Its identity
// survives credential rotation, but never follows a reassigned membership.
export function isManagedConnection(id: string) {
  return /^c10d[0-9a-f]{4}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/u.test(id)
}

// Pi's model picker and session binding use a qualified ID. The supplier
// request and its spend limit use the exact model in the pinned offer.
export function managedPiModel(model: string) {
  return `${piProvider['custom-openai']}/${model}`
}

export function managedCatalog(seat: Seat) {
  const ai = config.cloud.aiProvider

  if (!config.cloud.enabled || !ai || (!config.cloud.fixtures && !ai.location)) return
  const key = noticeId(seat)
  const connectionId = [
    `c10d${key.slice(0, 4)}`,
    key.slice(4, 8),
    `5${key.slice(8, 11)}`,
    `a${key.slice(11, 14)}`,
    key.slice(14, 26),
  ].join('-')
  const processor = new URL(ai.baseUrl).hostname
  const location = ai.location ?? 'Test environment'
  const version = hash('managed-ai-v1', AI_CONSENT_VERSION, ai.baseUrl, ai.model, location)

  return {
    connectionId,
    version,
    processor,
    location,
    model: ai.model,
    limits: managedLimits,
  }
}

export function managedRuntime(machine: { deviceId: string; userId: string }) {
  return localRuntimeId({ userId: machine.userId, deviceId: machine.deviceId, provider: 'pi' })
}
