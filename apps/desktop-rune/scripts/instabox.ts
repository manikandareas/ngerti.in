// Account verification only. Never starts, resumes, lists or opens provider machines.
// bun --no-env-file scripts/instabox.ts --live
import { parseEnv } from 'node:util'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { backend, stopChild } from '../../desktop/scripts/installed-fixture'

if (process.argv[2] !== '--live') throw Error('Pass --live for the isolated Instabox account check')
const cwd = join(import.meta.dir, '..')
const env = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR }
const args = ['cargo', 'test', '--locked', '--offline', '-j', '3', 'live_instabox_account']
const build = Bun.spawn([...args, '--no-run'], { cwd, env, stderr: 'inherit' })
if (await build.exited) throw Error('Could not build the Rune account probe')
const key = parseEnv(await Bun.file(join(cwd, '../server/.env')).text()).INSTABOX_API_KEY?.trim()
if (!key || /\s/u.test(key)) throw Error('Set INSTABOX_API_KEY in the local server environment')

// Only boolean availability is reported, never account details, balances or IDs.
const response = await fetch('https://api.instabox.sh/v1/usage', {
  headers: { 'X-API-Key': key },
  redirect: 'error',
  signal: AbortSignal.timeout(12_000),
})
if (!response.ok) throw Error('Unable to read Instabox availability (HTTP ' + response.status + ')')
const usage = (await response.json()) as {
  machines: number
  limits: { maxMachines: number }
  cost: { creditRemainingUSD: number; running: number; remainingUSD: number; overageUSD: number }
}
if (
  !Number.isInteger(usage?.machines) ||
  !Number.isInteger(usage.limits?.maxMachines) ||
  !Number.isFinite(usage.cost?.creditRemainingUSD) ||
  !Number.isInteger(usage.cost?.running) ||
  !Number.isFinite(usage.cost?.remainingUSD) ||
  !Number.isFinite(usage.cost?.overageUSD)
)
  throw Error('Unrecognized Instabox usage response')
console.log('Instabox availability', {
  spareMachineSlot: usage.machines < usage.limits.maxMachines,
  runningMachine: usage.cost.running > 0,
  remainingCredit: usage.cost.creditRemainingUSD > 0,
  remainingAllowance: usage.cost.remainingUSD > 0,
  overage: usage.cost.overageUSD > 0,
})

const root = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-parity-'))
const children: Bun.Subprocess[] = []
try {
  const fixture = await backend(root, children)
  const test = Bun.spawn([...args, '--', '--ignored', '--nocapture'], {
    cwd,
    env: { ...env, NGERTIIN_RUNE_FIXTURE: root, NGERTIIN_RUNE_INSTABOX_PROBE: '1' },
    stdin: 'pipe',
    stdout: 'inherit',
    stderr: 'inherit',
  })
  children.push(test)
  const code = await Promise.race([
    fixture.readCode('instabox@example.test'),
    test.exited.then(() => null),
  ])
  // Keep credential input out of process arguments, environment and logs.
  if (code) test.stdin.write(code + '\n' + key + '\n')
  test.stdin.end()
  if (!code || (await test.exited)) throw Error('Instabox verification failed')
} finally {
  for (const child of children.reverse()) await stopChild(child)
  await rm(root, { recursive: true, force: true })
}
