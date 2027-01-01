// Billable, synthetic data only. Start a fresh deploy/knowledge replica and run setup:knowledge.
import { parseEnv } from 'node:util'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { backend, stopChild } from '../../desktop/scripts/installed-fixture'

const port = Number(process.env.KNOWLEDGE_DB_PORT ?? 27027)
const password = process.env.KNOWLEDGE_DB_PASSWORD
if (
  !password ||
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65535 ||
  process.argv[2] !== '--live'
)
  throw Error('Use --live and set KNOWLEDGE_DB_PASSWORD for the disposable test replica')
const cwd = join(import.meta.dir, '..')
const openaiKey = parseEnv(await Bun.file(join(cwd, '../../.env')).text()).OPENAI_API_KEY
if (!openaiKey) throw Error('Set OPENAI_API_KEY in the local project')
const testMongoUri = `mongodb://knowledge:${encodeURIComponent(password)}@127.0.0.1:${port}/?authSource=admin&directConnection=true&serverSelectionTimeoutMS=5000`
const env = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR }
const args = ['cargo', 'test', '--locked', '--offline', '-j', '3', 'live_team_knowledge']
const build = Bun.spawn([...args, '--no-run'], { cwd, env, stderr: 'inherit' })
if (await build.exited) throw Error('Build the Rune probes first')

const root = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-parity-'))
const children: Bun.Subprocess[] = []
try {
  const fixture = await backend(root, children, undefined, undefined, { testMongoUri, openaiKey })
  const test = Bun.spawn([...args, '--', '--ignored', '--nocapture'], {
    cwd,
    env: { ...env, NGERTIIN_RUNE_FIXTURE: root, NGERTIIN_RUNE_KNOWLEDGE_PROBE: '1' },
    stdin: 'pipe',
    stdout: 'inherit',
    stderr: 'inherit',
  })
  children.push(test)
  const code = await Promise.race([
    fixture.readCode('knowledge@example.test'),
    test.exited.then(() => null),
  ])
  if (code) test.stdin.write(code + '\n')
  test.stdin.end()
  if (!code || (await test.exited)) throw Error('Knowledge check failed')
} finally {
  for (const child of children.reverse()) await stopChild(child)
  await rm(root, { recursive: true, force: true })
}
