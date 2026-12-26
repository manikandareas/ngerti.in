import { config } from '@/config'
import { cloudStore } from '@/lib/billing/records'
import { cloudTransaction } from '@/lib/billing/storage'
import { adminStore } from '@/lib/cloud-admin/store'
import { db } from '@/lib/db'
import { checkLedger, recoverCloud } from '@/lib/metering/recovery'

import { ended, operations } from './store'

const excluded = [
  'user_sessions',
  'cli_tokens',
  'cloud_downloads',
  'cloud_private_exports',
  'cloud_routine_notices',
  'agent_cloud_pending',
  'agent_device_join_tokens',
  'agent_devices',
  'operator_sessions',
  'agent_triggers',
]

// This runs only against an isolated, offline restore, before any listener,
// scheduler, email worker, or supplier client starts. Do not apply to restarts.
export async function fenceRestoredApplication() {
  if (!config.cloud.stopped || config.cloud.provisioning || config.cloud.managedAI)
    throw new Error('Restore requires all execution gates closed')
  for (const name of excluded) {
    if (
      await db()
        .collection(name)
        .findOne({}, { projection: { _id: 1 } })
    )
      throw new Error('Restored access or delivery state remained')
  }
  await recoverCloud(true)
  await cloudTransaction(async (tx) => {
    const opts = { session: tx.session }

    // The backup cannot establish whether an incident email was already delivered.
    await adminStore().incidents.updateMany(
      { ownerAlert: { $in: ['queued', 'sending'] } },
      { $set: { ownerAlert: 'uncertain' } },
      opts,
    )
    await operations().updateMany(
      { state: { $nin: ended } },
      {
        $set: { state: 'failed', reason: 'interrupted', changedAt: tx.now },
        $unset: { dispatching: '' },
      },
      opts,
    )
    const { allocations, events } = cloudStore()

    await allocations.updateMany(
      { live: true, quarantinedAt: { $exists: false } },
      {
        $set: { quarantinedAt: tx.now, issue: 'restored_state' },
      },
      opts,
    )
    // An old replica can no longer own an observation. Preserve every supplier
    // intent, operation key, hold and receipt for read-only reconciliation.
    await events.updateMany({ observer: { $exists: true } }, { $unset: { observer: '' } }, opts)
  })
  await checkLedger()
}
