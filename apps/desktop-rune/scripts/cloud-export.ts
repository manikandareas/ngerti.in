// A private loopback API and replica. No live accounts, providers or billing.
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { backend, stopChild } from '../../desktop/scripts/installed-fixture'

const databaseProgram = process.env.NGERTIIN_TEST_MONGOD || Bun.which('mongod')
if (!databaseProgram) throw Error('Set NGERTIIN_TEST_MONGOD to a local mongod executable.')
const cwd = join(import.meta.dir, '..')
const args = ['cargo', 'test', '--locked', '--offline', '-j', '3', 'private_cloud_export']
const build = Bun.spawn([...args, '--no-run'], { cwd, stderr: 'inherit' })
if (await build.exited) throw Error('Build the Rune probes first')

const root = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-parity-'))
const children: Bun.Subprocess[] = []
try {
  const fixture = await backend(root, children, undefined, { cloud: true, databaseProgram })
  const test = Bun.spawn([...args, '--', '--ignored', '--nocapture'], {
    cwd,
    env: { ...process.env, NGERTIIN_RUNE_CLOUD_FIXTURE: root },
    stdin: 'pipe',
    stdout: 'inherit',
    stderr: 'inherit',
  })
  children.push(test)
  const code = await Promise.race([
    fixture.readCode('one@example.test'),
    test.exited.then(() => null),
  ])
  if (code) test.stdin.write(code + '\n')
  test.stdin.end()
  if (!code || (await test.exited)) throw Error('Private export check failed')
} finally {
  for (const child of children.reverse()) await stopChild(child)
  await rm(root, { recursive: true, force: true })
}
