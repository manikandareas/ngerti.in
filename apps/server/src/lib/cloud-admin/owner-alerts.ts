import { config } from '@/config'
import { cloudTransaction } from '@/lib/billing/storage'
import { escapeHtml, isEmailConfigured, sendEmail } from '@/lib/email'
import { SENDABLE_EMAIL } from '@/lib/email-otp-address'
import { logEvent } from '@/lib/observability'

import { currentOwner } from './identity'
import { adminStore } from './store'

export async function deliverOwnerAlerts() {
  const to = config.cloudAdmin.alertEmail

  if (!to) return
  if (!isEmailConfigured() || !SENDABLE_EMAIL.test(to) || to.length > 254)
    throw new Error('Invalid Cloud Owner alert configuration')
  const { incidents } = adminStore()

  // Claim before sending. A provider timeout or a lost response cannot safely be retried.
  await incidents.updateMany(
    { ownerAlert: 'sending', alertClaimedAt: { $lte: new Date(Date.now() - 120_000) } },
    { $set: { ownerAlert: 'uncertain' } },
  )
  for (let i = 0; i < 10; i++) {
    const incident = await cloudTransaction(async (tx) => {
      const claim = await incidents.findOneAndUpdate(
        { ownerAlert: 'queued', state: 'open' },
        { $set: { ownerAlert: 'sending', alertClaimedAt: tx.now } },
        { session: tx.session, sort: { at: 1 }, returnDocument: 'after' },
      )

      if (claim) await currentOwner(tx, true)

      return claim
    })

    if (!incident) return
    const { _id, ref, kind, alertClaimedAt } = incident
    const text = `Cloud incident: ${kind}. Open Ngertiin Admin and review ${ref}.`
    let accepted = false

    try {
      await sendEmail(
        {
          to,
          subject: 'Ngertiin Cloud incident',
          text,
          html: `<p>${escapeHtml(text)}</p>`,
        },
        'alertFrom',
      )
      accepted = true
    } catch {
      logEvent('error', 'cloud.owner_alert_unconfirmed', { ref })
    }
    await incidents.updateOne(
      { _id, ownerAlert: 'sending', alertClaimedAt },
      { $set: { ownerAlert: accepted ? 'accepted' : 'uncertain' } },
      { writeConcern: { w: 'majority' } },
    )
    if (!accepted) break
  }
}

// Runs only in the private admin process, independently of the Computer worker.
export function startOwnerAlerts() {
  if (!config.cloudAdmin.alertEmail || config.cloud.fixtures) return
  let active: Promise<void> | undefined
  const timer = setInterval(() => {
    active ??= deliverOwnerAlerts()
      .catch(() => {
        logEvent('error', 'cloud.owner_alert_worker_failed', {})
      })
      .finally(() => {
        active = undefined
      })
  }, 15_000)

  return async () => {
    clearInterval(timer)
    await active
  }
}
