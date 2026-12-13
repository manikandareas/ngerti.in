// Fixture only: use exactly one explicitly authorized OpenCode connection.
import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { probeLocalModels } from '../apps/web/host/main/local-runtime/model-probe'

const [rootArg, adapterArg, node, opencode, ownerLogin, connection = 'openai'] =
  process.argv.slice(2)

assert.ok(rootArg && adapterArg && node && opencode && ownerLogin)
assert.ok(connection === 'openai' || connection === 'opencode-go')
const root = resolve(rootArg),
  adapter = resolve(adapterArg)

assert.ok(root.endsWith('/.dev/project-workspace-e2e/real-opencode-mac'))
const home = root + '/agent-home'

for (const dir of [
  'gateway-home',
  'workspace',
  'agent-home/.local/share/opencode',
  'agent-home/.config/opencode',
])
  await mkdir(root + '/' + dir, { recursive: true, mode: 0o700 })
const owner = JSON.parse(await readFile(ownerLogin, 'utf8'))

assert.equal(
  owner[connection]?.type,
  connection === 'openai' ? 'oauth' : 'api',
  'Only the explicitly selected existing connection is allowed.',
)
await writeFile(
  home + '/.local/share/opencode/auth.json',
  JSON.stringify({ [connection]: owner[connection] }),
  { mode: 0o600 },
)
await writeFile(
  home + '/.config/opencode/opencode.json',
  JSON.stringify({ enabled_providers: [connection] }),
  { mode: 0o600 },
)
const env = {
  PATH: process.env.PATH!,
  HOME: home,
  USERPROFILE: home,
  XDG_DATA_HOME: home + '/.local/share',
  XDG_CONFIG_HOME: home + '/.config',
  NGERTIIN_AGENT_HOME: home,
  NGERTIIN_RUNTIME_WORKSPACE: root + '/workspace',
  NGERTIIN_MCP_BRIDGE: adapter + '/mcp-http-bridge.mjs',
  OPENCODE_DISABLE_AUTOUPDATE: '1',
}
const login = spawnSync(opencode, ['auth', 'list'], { env, encoding: 'utf8' })

assert.equal(login.status, 0)
assert.match(
  login.stdout + login.stderr,
  connection === 'openai' ? /OpenAI.*oauth/i : /OpenCode Go.*api/i,
)
const entry = adapter + '/index.mjs'
const catalog = await probeLocalModels({
  nodeExecPath: node,
  adapter: entry,
  cwd: env.NGERTIIN_RUNTIME_WORKSPACE,
  env,
})

assert.ok(
  catalog.models.some((m) => m.id.startsWith(connection + '/')),
  'The genuine OpenCode ACP catalog must offer the selected connection: ' +
    catalog.models.map((model) => model.id).join(', '),
)
const auth = randomBytes(32).toString('hex'),
  control = createHmac('sha256', auth).update('ngertiin-runtime-control-v1').digest('hex')

await writeFile(
  root + '/gateway-config.json',
  JSON.stringify({ gateway: 'ws://127.0.0.1:18345/acp', auth, control, catalog }),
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
  'Genuine OpenCode ACP catalog verified with the isolated selected connection:',
  connection,
  catalog.models.length,
  'models',
)
