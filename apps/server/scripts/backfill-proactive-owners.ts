// bun scripts/backfill-proactive-owners.ts [--apply]. Always inventory before writing.
import { backfillProactiveOwners } from '../src/lib/agent/proactive-migration'
import { setupProactiveDeliveryIndexes } from '../src/lib/agent/proactive-store'
import { closeDb, connectDb } from '../src/lib/db'

await connectDb()
try {
  console.log('Inventory', await backfillProactiveOwners())
  if (process.argv.includes('--apply')) {
    await setupProactiveDeliveryIndexes()
    console.log('After setup', await backfillProactiveOwners(true))
  }
} finally {
  await closeDb()
}
