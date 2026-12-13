// Fixture only: use exactly one explicitly authorized OAuth entry.
import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { probeLocalModels } from '../apps/web/host/main/local-runtime/model-probe'

const [rootArg, adapterArg, node, pi, ownerLogin, connection = 'commandcode'] =
  process.argv.slice(2)

assert.ok(rootArg && adapterArg && node && pi && ownerLogin)
assert.ok(connection === 'commandcode' || connection === 'openai-codex')
const model = connection === 'commandcode' ? 'claude-haiku-4-5-20251001' : 'gpt-6.1-sol'
const root = resolve(rootArg),
  adapter = resolve(adapterArg)

assert.ok(root.endsWith('/.dev/project-workspace-e2e/real-pi-mac'))
const home = root + '/agent-home'

for (const dir of ['gateway-home', 'workspace', 'agent-home/.pi/agent'])
  await mkdir(root + '/' + dir, { recursive: true, mode: 0o700 })
const owner = JSON.parse(await readFile(ownerLogin, 'utf8'))

assert.equal(owner[connection]?.type, 'oauth')
await writeFile(
  home + '/.pi/agent/auth.json',
  JSON.stringify({ [connection]: owner[connection] }),
  {
    mode: 0o600,
  },
)
await writeFile(
  home + '/.pi/agent/settings.json',
  JSON.stringify({
    defaultProvider: connection,
    defaultModel: model,
    quietStartup: true,
    enableInstallTelemetry: false,
  }),
  { mode: 0o600 },
)
const env = {
  PATH: process.env.PATH!,
  HOME: home,
  USERPROFILE: home,
  NGERTIIN_AGENT_HOME: home,
  NGERTIIN_AGENT_EXECUTABLE: pi,
  PI_CODING_AGENT_DIR: home + '/.pi/agent',
  NGERTIIN_RUNTIME_WORKSPACE: root + '/workspace',
  NGERTIIN_MCP_BRIDGE: adapter + '/mcp-http-bridge.mjs',
}
const entry = adapter + '/index.mjs'
const catalog = await probeLocalModels({
  nodeExecPath: node,
  adapter: entry,
  cwd: env.NGERTIIN_RUNTIME_WORKSPACE,
  env,
})

assert.ok(
  catalog.models.some((m) => m.id.includes(connection) && m.id.includes(model)),
  'Genuine Pi ACP catalog must offer the selected connection: ' +
    catalog.models.map((m) => m.id).join(', '),
)
const auth = randomBytes(32).toString('hex'),
  control = createHmac('sha256', auth).update('ngertiin-runtime-control-v1').digest('hex')

await writeFile(
  root + '/gateway-config.json',
  JSON.stringify({ gateway: 'ws://127.0.0.1:18346/acp', auth, control, catalog }),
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
  'Genuine Pi ACP catalog verified with isolated OAuth:',
  connection,
  catalog.models.length,
  'models',
)
