import { randomUUID } from 'node:crypto'

import { digest } from '@/lib/billing/mutation'
import { cloudStore } from '@/lib/billing/records'
import { stale, unavailable } from '@/lib/entitlements/scope'
import { AppError } from '@/lib/errors'

import { audit, invalid, unverified } from './audit'
import { projectBudget } from './budget'
import { machineAction, pending, reconciled, setControl } from './containment'
import { funding, teamFor } from './funding'
import { attempt, revoke, verifyStep } from './identity'
import { openIncident } from './incidents'
import { decideInvitation } from './invitations'
import { GLOBAL, policy } from './policy'
import { requestRotation, verifyRotation } from './rotation'
import { adminStore } from './store'

import type { ActionInput, Command } from './contract'
import type { Principal } from './identity'
import type { Incident, Policy } from './store'
import type { Transaction } from '@/lib/billing/storage'

export const scopeOf = (c: Command) => ('teamId' in c ? c.teamId : undefined) ?? GLOBAL
type CaseCommand = Extract<Command, { action: 'incident' }>
async function verifyResolution(tx: Transaction, c: CaseCommand, item: Incident) {
  const { notifications } = adminStore()
  const opts = { session: tx.session }
  const { teamId } = item

  if (item.state !== 'acknowledged' || c.next !== 'reconciled') throw pending()
  const undelivered = await notifications.findOne({ teamId, ref: c.ref, state: 'failed' }, opts)

  if (undelivered && (!undelivered.alertedAt || item.next !== 'contact_customer')) throw pending()
  switch (item.kind) {
    case 'billing_review':
      throw pending()
    case 'rotation_requested':
      return verifyRotation(tx, item.ref)
    case 'budget_stop':
    case 'budget_warning':
      if ((await projectBudget(tx)).status !== 'active') throw pending()

      return
    case 'notification_failed':
      if (!undelivered) throw pending()

      return
    case 'routine_blocked':
      if (
        !(await notifications.findOne(
          { teamId, ref: c.ref, kind: 'inbox', state: 'recorded' },
          opts,
        ))
      )
        throw pending()

      return
    case 'ledger_mismatch':
      if (await cloudStore().accounts.findOne({ _id: teamId, suspended: true }, opts))
        throw pending()
      break
    case 'pending_usage':
    case 'supplier_unknown':
    case 'setup_failed':
    case 'usage_loss':
    case 'unmatched_machine':
    case 'stop_pending':
      break
  }
  await reconciled(tx, c.teamId, item.userId)
}

async function reviewIncident(tx: Transaction, c: CaseCommand) {
  const { incidents } = adminStore()
  const opts = { session: tx.session }
  const teamId = c.teamId ?? GLOBAL
  const item = await incidents.findOne(
    { ref: c.ref, teamId, revision: c.caseRevision, state: { $ne: 'resolved' } },
    opts,
  )

  if (!item) throw stale()
  if (c.state === 'resolved') await verifyResolution(tx, c, item)
  await incidents.updateOne(
    { _id: item._id },
    { $set: { state: c.state, next: c.next, updated: tx.now }, $inc: { revision: 1 } },
    opts,
  )

  return { subject: c.ref, before: item.state, after: `${c.state} / ${c.next}` }
}

async function apply(
  tx: Transaction,
  who: Principal,
  input: ActionInput,
  controls: Policy,
  id: string,
) {
  const c = input.command
  const teamId = scopeOf(c)
  const opts = { session: tx.session }

  switch (c.action) {
    case 'invite':
    case 'resend_invite':
    case 'revoke_invite':
      return decideInvitation(tx, controls, c, id, {
        ownerId: who.owner.userId,
        caseRef: input.caseRef,
      })
    case 'stop':
    case 'reopen':
    case 'suspend':
    case 'restore':
      return setControl(tx, controls, c, id)
    case 'pause':
    case 'quarantine':
    case 'release':
    case 'drain':
      return machineAction(tx, c)
    case 'activate_trial':
    case 'grant':
    case 'adjust_allowance':
    case 'limits':
    case 'reset_limits':
    case 'reverse':
      return funding(tx, who.owner.userId, controls, c, {
        teamId,
        actorId: 'cloud-owner',
        transaction: tx,
        key: id,
        reason: input.reason,
      })
    case 'incident':
      if (input.caseRef !== c.ref) throw invalid()

      return reviewIncident(tx, c)
    case 'flag': {
      const entry = await cloudStore().journal.findOne({ _id: c.entryId, teamId }, opts)

      if (!entry) throw unavailable()
      const item = await openIncident(tx, entry, `flag-${entry._id}`, {
        kind: 'ledger_mismatch',
        operationId: entry.operationId,
      })

      if (item.state === 'resolved') throw stale()

      return { subject: entry._id, before: 'posting', after: item.ref }
    }
    case 'rotation':
      return requestRotation(tx, id, c.model)
    case 'revoke': {
      if (c.ref === who.session.ref) throw invalid()
      await revoke(tx, c.ref)

      return { subject: c.ref, before: 'active', after: 'revoked' }
    }
  }
}

async function checkCaseTarget(tx: Transaction, c: Command, ref: string) {
  const scope = scopeOf(c)
  const incident = await adminStore().incidents.findOne(
    { ref, ...(scope === GLOBAL ? {} : { teamId: scope }) },
    { session: tx.session },
  )

  if (!incident) throw unavailable()
  if (!('allocationId' in c) || !incident.allocationId) return
  if (incident.allocationId !== c.allocationId || incident.generation !== c.generation)
    throw stale()
}

// Session authorization has already run in this same transaction. Replays
// return only the original receipt and can never consume a second TOTP.
export async function change(tx: Transaction, who: Principal, input: ActionInput, key: string) {
  if (!/^[a-zA-Z0-9._-]{16,96}$/.test(key)) throw invalid()
  const { command: c, revision, caseRef, reason } = input

  if (who.session.stopOnly && c.action !== 'stop') throw unavailable()
  const { receipts, policies } = adminStore()
  const _id = digest(who.owner.userId, scopeOf(c), c.action, key)
  const fingerprint = digest(c, revision, caseRef, reason)
  const opts = { session: tx.session }
  const prior = await receipts.findOne({ _id }, opts)

  if (prior) {
    if (prior.fingerprint !== fingerprint)
      throw new AppError(409, 'idempotency_conflict', 'The request has changed')

    return prior.result
  }
  const scope = scopeOf(c)
  const p = await policy(tx, scope, true)

  if (p.revision !== revision) throw stale()
  if (scope !== GLOBAL) await teamFor(tx, scope)
  if (caseRef.startsWith('NG-')) await checkCaseTarget(tx, c, caseRef)
  if (!['stop', 'incident', 'flag'].includes(c.action)) {
    if (!input.code) throw unverified()
    // Failed MFA attempts must survive the aborted business transaction.
    // The owner fence serializes checks. Replays and stale inputs skip this path.
    const counter = await attempt('step')

    await verifyStep(tx, who.owner, input.code)
    await adminStore().attempts.deleteOne({ _id: counter })
  }
  const id = randomUUID()
  const changes = await apply(tx, who, input, p, id)
  const result = { id, revision: ++p.revision }
  const updated = await policies.replaceOne({ _id: scope, revision }, p, opts)

  if (!updated.matchedCount) throw stale()
  await audit(
    tx,
    {
      actor: 'owner',
      action: c.action,
      ...(scope === GLOBAL ? {} : { teamId: scope }),
      reason,
      caseRef,
      ...changes,
    },
    c.action === 'stop',
  )
  await receipts.insertOne({ _id, fingerprint, result }, opts)

  return result
}
