import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { runClaudeLogin } from '../image/claude-login.mjs'

const loginScript = fileURLToPath(new URL('../image/claude-login.mjs', import.meta.url))

const onManagedRuntime =
  process.env.HOME?.startsWith('/home/node') === true &&
  Object.keys(process.env).some((name) => name.startsWith('NGERTIIN_RUNTIME'))
const spawnsCli = { skip: onManagedRuntime && 'never spawns a sign-in on a managed runtime' }

const URL_LINE =
  "If the browser didn't open, visit: https://claude.com/cai/oauth/authorize?code=true&client_id=c&state=s\n"

const FAKE_CLI = `
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline';
const target = process.argv[2];
if (process.argv.slice(-3).join(' ') === 'auth status --json') {
  let loggedIn = false;
  try { loggedIn = Boolean(readFileSync(target, 'utf8')); } catch {}
  process.stdout.write(JSON.stringify({ loggedIn }));
  process.exit(loggedIn ? 0 : 1);
}
if (process.argv.slice(-3).join(' ') !== 'auth login --claudeai') process.exit(2);
process.stdout.write(${JSON.stringify(URL_LINE)});
createInterface({ input: process.stdin }).on('line', (line) => {
  if (line !== 'good-code#state') process.exit(4);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify({ ok: true }));
  process.exit(0);
});
`

test('the retired --long-lived CLI flag is rejected', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'claude-long-lived-retired-'))
  t.after(() => rm(home, { recursive: true, force: true }))

  const run = spawnSync(process.execPath, [loginScript, '--long-lived'], {
    env: { HOME: home, PATH: process.env.PATH },
    encoding: 'utf8',
  })
  assert.equal(run.status, 1)
  assert.deepEqual(JSON.parse(run.stdout.trim()), { type: 'error', reason: 'failed' })
})

test(
  'standard login cleans up any leftover legacy .ngertiin-oauth-token.json file',
  spawnsCli,
  async (t) => {
    const home = await mkdtemp(join(tmpdir(), 'claude-legacy-cleanup-'))
    const configDir = join(home, '.claude')
    const legacyFile = join(configDir, '.ngertiin-oauth-token.json')
    const script = join(home, 'cli.mjs')
    const credential = join(configDir, '.credentials.json')
    const input = new PassThrough()
    t.after(() => rm(home, { recursive: true, force: true }))

    await mkdir(configDir, { recursive: true })
    await writeFile(legacyFile, JSON.stringify({ token: 'sk-ant-oat01-legacy', expiresAt: '2099-01-01T00:00:00Z' }))
    await writeFile(script, FAKE_CLI)

    await runClaudeLogin({
      executable: process.execPath,
      args: [script, credential],
      home,
      configDir,
      input,
      emit: (frame) => {
        if (frame.type === 'authorize') input.write('good-code#state\n')
      },
    })

    await assert.rejects(readFile(legacyFile), { code: 'ENOENT' })
  },
)
