import { config } from '@/config'
import { projectBudget } from '@/lib/cloud-admin/budget'
import { blocked, disabled, GLOBAL, policy } from '@/lib/cloud-admin/policy'
import { CREDIT } from '@/lib/metering/journal'

import type { Seat } from '@/lib/billing/records'
import type { Transaction } from '@/lib/billing/storage'

export const personalAllowance = { credits: 150, seconds: 60 * 3600 }

// A billing anchor on the 31st falls on the last day of a shorter month.
export function nextMonth(start: Date) {
  const end = new Date(start)

  end.setUTCMonth(start.getUTCMonth() + 1, 1)
  const last = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0))

  end.setUTCDate(Math.min(start.getUTCDate(), last.getUTCDate()))

  return end
}

// Read-only estimate before checkout or fulfillment. The ledger rechecks under its admission lock.
export async function eligible(
  tx: Transaction,
  seat: Seat,
  start = tx.now,
  end = nextMonth(start),
) {
  const { enrollment, stopped, fixtures, budget, managedAI, provisioning } = config.cloud

  if (!enrollment || stopped || (!fixtures && (!budget || !managedAI || !provisioning)))
    return false
  const global = await policy(tx, GLOBAL)
  const team = await policy(tx, seat.teamId)

  if (
    blocked(team, seat.userId, tx.now) ||
    disabled(global, 'enrollment', tx.now) ||
    disabled(team, 'enrollment', tx.now)
  )
    return false
  if (!budget) return fixtures
  if (start < new Date(budget.start) || end > new Date(budget.end)) return false
  const projected = await projectBudget(tx, {
    ai: personalAllowance.credits * CREDIT,
    seconds: personalAllowance.seconds,
  })

  return projected.status === 'active' || projected.status === 'warning'
}
