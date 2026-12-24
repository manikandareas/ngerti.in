import { z } from 'zod'

import { optional } from './env'

import type { InstanceMode } from './platform'

function switchValue(name: string, raw?: string) {
  if (raw === undefined || raw === '0' || raw === 'false') return false
  if (raw === '1' || raw === 'true') return true
  throw new Error(`NGERTIIN_CLOUD_${name} must be 0 or 1`)
}

const cents = z.number().int().positive().max(100_000_000)
const budget = z
  .object({
    start: z.string().datetime(),
    end: z.string().datetime(),
    aiCents: cents,
    computerCents: cents,
    aiReserveCents: cents,
    computerReserveCents: cents,
  })
  .strict()
  .refine(
    (b) =>
      Date.parse(b.start) < Date.parse(b.end) &&
      Date.parse(b.end) - Date.parse(b.start) <= 31 * 86400_000,
  )

function pilotBudget() {
  const raw = optional('NGERTIIN_CLOUD_PILOT_BUDGET')

  if (!raw) return
  try {
    return budget.parse(JSON.parse(raw))
  } catch {
    throw new Error('Invalid Cloud pilot budget or billing window')
  }
}

export function cloudConfig(mode: InstanceMode) {
  const enabled = switchValue('ENABLED', optional('NGERTIIN_CLOUD_ENABLED'))
  const flags = {
    budget: pilotBudget(),
    enrollment: switchValue('ENROLLMENT', optional('NGERTIIN_CLOUD_ENROLLMENT')),
    provisioning: switchValue('PROVISIONING', optional('NGERTIIN_CLOUD_PROVISIONING')),
    managedAI: switchValue('MANAGED_AI', optional('NGERTIIN_CLOUD_MANAGED_AI')),
    payments: switchValue('PAYMENTS', optional('NGERTIIN_CLOUD_PAYMENTS')),
    stopped: switchValue('GLOBAL_STOP', optional('NGERTIIN_CLOUD_GLOBAL_STOP')),
    fixtures: switchValue('FIXTURES', optional('NGERTIIN_CLOUD_FIXTURES')),
  }

  if (enabled && mode !== 'multi_tenant') throw new Error('Cloud requires multi_tenant mode')
  if (!enabled && Object.values(flags).some(Boolean))
    throw new Error('Cloud switches require NGERTIIN_CLOUD_ENABLED=1')
  if (flags.payments)
    throw new Error('Cloud checkout requires a qualified payment adapter and catalog')
  if ((flags.provisioning || flags.managedAI) && !flags.fixtures)
    throw new Error('Live Cloud providers have not been qualified')

  return { enabled, ...flags }
}
