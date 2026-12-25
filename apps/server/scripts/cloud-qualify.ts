// Opt-in operator tool. Use a dedicated probe key. Never load an application
// environment or start the backend, a worker, a model or an email client here.
import {
  closeSync,
  fsyncSync,
  openSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join } from 'node:path'

import { InstaBox, SupplierError } from '../src/lib/cloud-compute/instabox'
import { qualify } from '../src/lib/cloud-compute/qualification'
import { approval } from '../src/lib/cloud-compute/qualification-policy'

function privateFile(file: string) {
  if (!isAbsolute(file) || realpathSync(file) !== file)
    throw new Error('Expected a private absolute approval path')
  const parent = dirname(file)
  const folder = statSync(parent)
  const input = statSync(file)

  if (!input.isFile() || !folder.isDirectory() || folder.mode & 0o077 || input.mode & 0o077)
    throw new Error('Use a private approval file and directory')
  if (file.startsWith(`${realpathSync(join(import.meta.dir, '../../..'))}/`))
    throw new Error('Use storage outside the repository')

  return parent
}

async function main() {
  const file = process.argv[2]
  const key = process.env.NGERTIIN_PROBE_INSTABOX_KEY?.trim()

  if (!file || !key || process.argv.length !== 3)
    throw new Error('Missing disposable probe configuration')
  const folder = privateFile(file)
  const plan = approval.parse(JSON.parse(readFileSync(file, 'utf8')))
  const script = readFileSync(
    new URL('../../../deploy/cloud/qualification/pi-probe.mjs', import.meta.url),
    'utf8',
  )
  const descriptor = openSync(join(folder, `${plan.approval}.jsonl`), 'wx', 0o600)

  function record(step: string, detail?: Record<string, unknown>) {
    writeFileSync(
      descriptor,
      `${JSON.stringify({ at: new Date().toISOString(), step, ...detail })}\n`,
    )
    fsyncSync(descriptor)
  }
  try {
    await qualify(new InstaBox(key), plan, script, record)
    record('finished')
    console.log(
      'Disposable probe complete. Review inventory, costs and the remaining qualification gates.',
    )
  } catch (error) {
    const status = error instanceof SupplierError ? error.status : undefined
    const reason = error instanceof SupplierError ? error.code : 'unconfirmed'

    record('failed', { status, reason })
    throw error
  } finally {
    closeSync(descriptor)
  }
}
main().catch(() => {
  console.error(
    'Probe stopped. Check the approval, its private journal and the supplier inventory before another order.',
  )
  process.exitCode = 1
})
