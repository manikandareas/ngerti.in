// Read a private, already approved supplier receipt on stdin. No listeners,
// scheduler, machine writes, or release of quarantine are part of this tool.
import { readFileSync } from 'node:fs'

import { config } from '../src/config'
import { recordRestoredComputer } from '../src/lib/cloud-compute/restored-computer'
import { liveFleet } from '../src/lib/cloud-compute/supplier'
import { closeDb, connectDb } from '../src/lib/db'
import { assertCloudConfig } from '../src/lib/instance/cloud'

async function main() {
  assertCloudConfig(config)
  const fleet = liveFleet()

  if (!fleet || !config.cloud.stopped || config.cloud.provisioning || config.cloud.managedAI)
    throw new Error('Expected offline recovery configuration')
  const receipt: unknown = JSON.parse(readFileSync(0, 'utf8'))

  await connectDb()
  try {
    await recordRestoredComputer(fleet, receipt)
    console.log('Confirmed the stopped private disk. Quarantine remains in effect.')
  } finally {
    await closeDb()
  }
}

await main().catch(() => {
  console.error('Cannot confirm this restore. Keep execution disabled and reconcile the receipt.')
  process.exitCode = 1
})
