import { z } from 'zod'

import { PILOT_SIZE, fits, SupplierError } from './instabox'
import { id } from './instabox-schema'

import type { InstaBox, Machine } from './instabox'

const terms = z.object({
  workspace: id,
  isolated: z.literal(true),
  syntheticOnly: z.literal(true),
  approval: id,
  approvedUntil: z.string().datetime(),
  maximumCents: z.number().int().positive().max(100),
  quotedMaximumCents: z.number().int().nonnegative(),
  templateDigest: z.string().regex(/^sha256:[a-f0-9]{64}$/),
})

export const approval = z.discriminatedUnion('mode', [
  terms
    .extend({
      mode: z.literal('free-capability'),
      maximumCents: terms.shape.maximumCents.or(z.literal(0)),
      templateVersion: z.string().regex(/^[a-zA-Z0-9._-]{1,96}$/),
    })
    .strict(),
  terms.extend({ mode: z.literal('pilot'), snapshot: id }).strict(),
])
export type Approval = z.infer<typeof approval>
export const FREE_SIZE = { ...PILOT_SIZE, vcpus: 4, memMiB: 8192 }
export const MINUTE = 60_000
export const registry = 'registry.npmjs.org'

export function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new SupplierError(409, reason)
}

export async function preflight(api: InstaBox, plan: Approval) {
  check(plan.quotedMaximumCents <= plan.maximumCents, 'quote_exceeds_approval')
  const [workspace, ...other] = await api.workspaces()

  check(workspace?.id === plan.workspace && !other.length, 'workspace_mismatch')
  const free = plan.mode === 'free-capability'

  check((workspace.tier.toLowerCase() === 'free') === free, 'tier_mismatch')
  const size = free ? FREE_SIZE : PILOT_SIZE

  check(
    workspace.allowedSpecs.some((s) => fits(s, size)),
    'size_unavailable',
  )
  check(!(await api.list()).length, 'workspace_in_use')
  const snapshots = await api.snapshots()

  if (plan.mode === 'pilot') {
    const [base] = snapshots

    check(
      snapshots.length === 1 &&
        base?.id === plan.snapshot &&
        base.orgId === plan.workspace &&
        base.status === 'ready' &&
        base.template?.digest === plan.templateDigest,
      'baseline_unconfirmed',
    )
  } else check(!snapshots.length, 'workspace_in_use')
  check(Date.parse(plan.approvedUntil) > Date.now() + 35 * MINUTE, 'approval_window')

  return size
}

export function checkProtection(
  vm: Machine,
  plan: Approval,
  created: number,
  networkClosed: boolean,
) {
  const free = plan.mode === 'free-capability'
  const deadline = Date.parse(vm.deleteAt ?? '')

  check(deadline > Date.now() + MINUTE && deadline <= created + 31 * MINUTE, 'deletion_deadline')
  check(
    fits(vm.spec, free ? FREE_SIZE : PILOT_SIZE) &&
      (vm.free === true) === free &&
      vm.template.digest === plan.templateDigest &&
      vm.vault === false,
    'unexpected_machine',
  )
  check(
    vm.storage.persistent && vm.storage.sizeGiB === 20 && vm.storage.mountPath === '/data',
    'unexpected_storage',
  )
  checkNetwork(vm, networkClosed)
  if (!free) check(vm.maxRunMinutes === 15, 'runtime_limit')
}

function checkNetwork(vm: Machine, networkClosed: boolean) {
  const policy = vm.networkPolicy
  const domains = policy?.allowDomains ?? []

  check(policy?.outbound === 'restricted' && !policy.allowCidrs?.length, 'network_policy')
  if (networkClosed) check(!domains.length, 'outbound_access')
  else check(domains.length === 1 && domains[0] === registry, 'unexpected_domain')
}
