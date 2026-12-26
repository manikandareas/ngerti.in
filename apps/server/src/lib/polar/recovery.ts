import { logError } from '@/lib/observability'

import { accounts, reconcile } from './billing'

// Run separately from the Computer recovery loop so a slow processor cannot stall usage settlement.
export function startPolarRecovery() {
  let stopped = false
  let running: Promise<void> | undefined

  async function sweep(restart: boolean) {
    const due = restart
      ? {}
      : { $or: [{ nextSync: { $exists: false } }, { nextSync: { $lte: new Date() } }] }

    for await (const row of accounts().find(due)) {
      if (stopped) return
      try {
        await reconcile(row)
      } catch (error) {
        logError('polar.reconciliation_failed', error)
      }
    }
  }

  function run(restart: boolean) {
    if (running) return
    running = sweep(restart)
      .catch((error: unknown) => {
        logError('polar.recovery_failed', error)
      })
      .finally(() => {
        running = undefined
      })
  }

  run(true)
  const timer = setInterval(() => {
    run(false)
  }, 30_000)

  return async () => {
    stopped = true
    clearInterval(timer)
    await running
  }
}
