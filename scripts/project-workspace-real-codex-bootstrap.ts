// Fixture only; requires explicit authorization to use the installed Codex login.
// Does not import personal configuration or any API-key environment.
import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdir, lstat, symlink, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { probeLocalModels } from '../apps/web/host/main/local-runtime/model-probe'

const [rootArg, adapterArg, node, codex, ownerLogin] = process.argv.slice(2)

assert.ok(rootArg && adapterArg && node && codex && ownerLogin)
const root = resolve(rootArg),
  adapter = resolve(adapterArg)

assert.ok(
  root.includes('/.ngertiin-real-codex-e2e.') ||
    root.endsWith('/.dev/project-workspace-e2e/real-codex-mac'),
)
for (const dir of ['host-home', 'gateway-home', 'agent-home', 'codex-home', 'workspace'])
  await mkdir(root + '/' + dir, { recursive: true, mode: 0o700 })
const authFile = root + '/codex-home/auth.json'

if (!(await lstat(authFile).catch(() => null))) await symlink(ownerLogin, authFile)
const env = {
  PATH: process.env.PATH!,
  HOME: root + '/agent-home',
  USERPROFILE: root + '/agent-home',
  CODEX_HOME: root + '/codex-home',
  CODEX_PATH: codex,
  NGERTIIN_MCP_BRIDGE: adapter + '/mcp-http-bridge.mjs',
  NGERTIIN_RUNTIME_WORKSPACE: root + '/workspace',
  MCP_TOOL_TIMEOUT: '1800000',
  MCP_TIMEOUT: '30000',
}
const login = spawnSync(codex, ['login', 'status'], { env, encoding: 'utf8' })

assert.equal(login.status, 0)
assert.match(
  login.stdout + login.stderr,
  /Logged in using ChatGPT/i,
  'Only the selected ChatGPT login is allowed',
)
const entry = adapter + '/node_modules/@agentclientprotocol/codex-acp/dist/index.js'
const catalog = await probeLocalModels({
  nodeExecPath: node,
  adapter: entry,
  cwd: env.NGERTIIN_RUNTIME_WORKSPACE,
  env,
})

assert.ok(catalog.models.some((m) => m.id === 'gpt-6.1-sol'))
const auth = randomBytes(32).toString('hex'),
  control = createHmac('sha256', auth).update('ngertiin-runtime-control-v1').digest('hex')
const gateway = 'ws://127.0.0.1:18344/acp'

await writeFile(
  root + '/gateway-config.json',
  JSON.stringify({ gateway, auth, control, catalog }),
  { mode: 0o600 },
)
await writeFile(
  root + '/openab.toml',
  [
    '[agent]',
    'command = ' + JSON.stringify(node),
    'args = ' + JSON.stringify([entry]),
    'working_dir = ' + JSON.stringify(env.NGERTIIN_RUNTIME_WORKSPACE),
    'inherit_env = []',
    '',
    '[agent.env]',
    ...Object.entries(env).map(([k, v]) => k + ' = ' + JSON.stringify(v)),
    '',
    '[pool]',
    'max_sessions = 8',
    'session_ttl_hours = 1',
    '',
  ].join('\n'),
  { mode: 0o600 },
)
console.log(
  'Verified ChatGPT login and available models:',
  catalog.models.map((m) => m.id).join(', '),
)
