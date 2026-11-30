import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { patchDesktopAdapter } from './adapter-patches.mjs'
import { ngertiinBoxDesktopMcpServers } from './box-desktop-mcp.mjs'

// The injected function calls ngertiinSessionHomeEnv from the adapter's scope.
globalThis.ngertiinSessionHomeEnv = (sessionEnv) => ({
  HOME: `/homes/${sessionEnv.NGERTIIN_SESSION_ID}`,
})

const bridge = [
  { name: 'ngertiin-tools', command: '/node', args: ['bridge.mjs', 'https://x'], env: [] },
]
const box = {
  NGERTIIN_DESKTOP_SESSION: '/bundle/desktop-session.mjs',
  NGERTIIN_DESKTOP_POOL: '/agent/desktops',
  NGERTIIN_DESKTOP_POOL_SIZE: '4',
  PATH: '/usr/bin',
}

test('a session on a Box gets a ngertiin-desktop server on its own desktop', () => {
  const servers = ngertiinBoxDesktopMcpServers(bridge, { NGERTIIN_SESSION_ID: 's1' }, box)

  assert.equal(servers.length, 2)
  assert.deepEqual(servers[1], {
    name: 'ngertiin-desktop',
    command: process.execPath,
    args: ['/bundle/desktop-session.mjs', 'serve'],
    env: [
      { name: 'NGERTIIN_SESSION_ID', value: 's1' },
      { name: 'NGERTIIN_DESKTOP_POOL', value: '/agent/desktops' },
      { name: 'NGERTIIN_DESKTOP_POOL_SIZE', value: '4' },
      { name: 'HOME', value: '/homes/s1' },
      { name: 'PATH', value: '/usr/bin' },
      { name: 'ELECTRON_RUN_AS_NODE', value: '1' },
    ],
  })
})

test('without a pool, a session id or servers, nothing changes', () => {
  assert.equal(
    ngertiinBoxDesktopMcpServers(bridge, { NGERTIIN_SESSION_ID: 's1' }, { PATH: '/usr/bin' }),
    bridge,
  )
  assert.equal(ngertiinBoxDesktopMcpServers(bridge, {}, box), bridge)
  assert.equal(ngertiinBoxDesktopMcpServers(undefined, { NGERTIIN_SESSION_ID: 's1' }, box), undefined)
  const own = [{ name: 'ngertiin-desktop', command: 'x', args: [] }]

  assert.equal(ngertiinBoxDesktopMcpServers(own, { NGERTIIN_SESSION_ID: 's1' }, box), own)
})

test('Codex on a Box gets the same ngertiin-desktop server, from its session env', () => {
  const handoff = (fallback) =>
    `config: ngertiinCodexSessionConfig(await this.createSessionConfig(request.cwd, additionalDirectories, ngertiinBridgeMcpServers(request.mcpServers${fallback})), request._meta),`
  // What the runtime's codex patch leaves in the bundle: its session-home helper, inlined.
  const sessionHome = readFileSync(
    new URL('../../runtime/image/session-home.mjs', import.meta.url),
    'utf8',
  )
  const source = [
    sessionHome,
    "      args: ['/opt/ngertiin-runtime/mcp-http-bridge.mjs', server.url],",
    "      env: [{ name: 'OPENAB_CREDENTIALS_DIR', value: dir }],",
    '    await ngertiinSyncRuntimeSkills(params);',
    '  async handleElicitation(params) {\n    try {',
    handoff(''),
    handoff(' ?? []'),
    handoff(''),
  ].join('\n')
  const patched = patchDesktopAdapter(source, 'codex')

  assert.equal(patched.match(/ngertiinBoxDesktopMcpServers\(ngertiinBridgeMcpServers/gu)?.length, 3)
  assert.match(
    patched,
    /request\.mcpServers \?\? \[\]\), request\._meta\?\.\['ai\.ngertiin\/codex'\]\?\.env/u,
  )
  assert.match(patched, /function ngertiinBoxDesktopMcpServers\(/u)
  // The env Codex's session carries names the session, as Claude's does.
  const servers = ngertiinBoxDesktopMcpServers(bridge, { NGERTIIN_SESSION_ID: 'c1' }, box)

  assert.equal(servers[1].name, 'ngertiin-desktop')
  assert.throws(() => patchDesktopAdapter(source.replace(handoff(' ?? []'), ''), 'codex'))
  // Without the runtime patch's helper underneath, the desktop patch refuses to build.
  assert.throws(
    () => patchDesktopAdapter(source.replace(sessionHome, ''), 'codex'),
    /ngertiinSessionHomeEnv/u,
  )
})
