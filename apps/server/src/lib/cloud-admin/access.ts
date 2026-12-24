import { config } from '@/config'

import { gates } from './containment'
import { limitsOf, teamFor } from './funding'
import { GLOBAL, policy } from './policy'

import type { Access, Controls } from './contract'
import type { Principal } from './identity'
import type { Policy } from './store'
import type { Transaction } from '@/lib/billing/storage'

export const controls = (p: Policy): Controls => ({
  revision: p.revision,
  stops: p.stops,
  until: p.until?.toISOString(),
  limits: limitsOf(p),
})

// This small projection remains available when normal reads cannot be audited.
export async function access(tx: Transaction, who: Principal, teamId?: string): Promise<Access> {
  if (teamId) await teamFor(tx, teamId)

  const stage = config.nodeEnv === 'production' ? 'Production' : 'Development'

  return {
    environment: config.cloud.fixtures ? 'Fixture' : stage,
    owner: who.owner.userId.slice(-6).toUpperCase(),
    stopOnly: Boolean(who.session.stopOnly),
    expires: who.session.expires.toISOString(),
    global: controls(await policy(tx, GLOBAL)),
    gates: gates(),
    ...(teamId ? { team: controls(await policy(tx, teamId)) } : {}),
  }
}
