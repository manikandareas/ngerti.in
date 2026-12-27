import assert from 'node:assert/strict'
import fs, { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { findAgentCli, npmShimTarget } from './agent-cli-find.ts'

/** What `npm install -g @anthropic-ai/claude-code` leaves in %APPDATA%\npm on Windows. */
function npmGlobal(withExe: boolean): {
  root: string
  shim: string
  exe: string
  done: () => void
} {
  const root = mkdtempSync(path.join(os.tmpdir(), 'ngertiin-npm-claude-'))
  const npm = path.join(root, 'AppData', 'Roaming', 'npm')
  const exe = path.join(npm, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
  const shim = path.join(npm, 'claude.cmd')

  mkdirSync(path.dirname(exe), { recursive: true })
  writeFileSync(
    shim,
    '@ECHO off\r\n"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*\r\n',
  )
  if (withExe) writeFileSync(exe, '', { mode: 0o755 })

  return { root, shim, exe, done: () => rmSync(root, { recursive: true, force: true }) }
}

test("on Windows, npm's claude.cmd shim resolves to the claude.exe it runs", (t) => {
  const { root, exe, done } = npmGlobal(true)
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

  // The Agent SDK spawns this path without a shell, and Node refuses a .cmd that way (EINVAL).
  Object.defineProperty(process, 'platform', { value: 'win32' })
  t.after(() => {
    Object.defineProperty(process, 'platform', platform)
    done()
  })
  const env = {
    USERPROFILE: root,
    APPDATA: path.join(root, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(root, 'AppData', 'Local'),
    PATH: '',
  }

  assert.equal(findAgentCli('claude-code', env), exe)
})

test('a claude.cmd without the npm package beside it is kept as found', (t) => {
  const { shim, done } = npmGlobal(false)

  t.after(done)
  assert.equal(npmShimTarget(shim), shim)
})

test('other CLIs are kept as found', () => {
  for (const file of [
    path.join('C:', 'Users', 'u', '.local', 'bin', 'claude.exe'),
    path.join('C:', 'Users', 'u', 'AppData', 'Roaming', 'npm', 'codex.cmd'),
  ])
    assert.equal(npmShimTarget(file), file)
})

test('macOS finds the CLI inside Codex.app', { skip: process.platform !== 'darwin' }, (t) => {
  const env = { HOME: '/Users/fixture', PATH: '/fixture/bin' }
  const relativeCli = 'Codex.app/Contents/Resources/codex'
  const systemCli = path.join('/Applications', relativeCli)
  const userCli = path.join(env.HOME, 'Applications', relativeCli)
  const chatgptCli = '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'
  const pathCli = path.join(env.PATH, 'codex')
  const available = new Set<fs.PathLike>([systemCli])

  t.mock.method(fs, 'accessSync', (file: fs.PathLike) => {
    if (!available.has(file)) throw new Error('Executable not found')
  })
  syncBuiltinESMExports()
  t.after(() => {
    t.mock.restoreAll()
    syncBuiltinESMExports()
  })

  assert.equal(findAgentCli('codex', env), systemCli)
  available.delete(systemCli)
  available.add(userCli)
  assert.equal(findAgentCli('codex', env), userCli)
  available.add(chatgptCli)
  assert.equal(findAgentCli('codex', env), chatgptCli)
  available.add(pathCli)
  assert.equal(findAgentCli('codex', env), pathCli)
})

test('Codex and OpenCode npm launchers resolve without a shell in a Windows profile', (t) => {
  const base = mkdtempSync(path.join(os.tmpdir(), 'CLI 日本語 '))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const codex = path.join(
    base,
    'node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe',
  )
  const opencode = path.join(base, 'node_modules/opencode-ai/bin/opencode.exe')

  for (const [name, binary] of [
    ['codex', codex],
    ['opencode', opencode],
  ] as const) {
    const shim = path.join(base, name + '.cmd')

    writeFileSync(shim, 'exit 1')
    assert.equal(npmShimTarget(shim), shim)
    mkdirSync(path.dirname(binary), { recursive: true })
    writeFileSync(binary, '', { mode: 0o755 })
    assert.equal(npmShimTarget(shim), binary)
  }
})

test('Muse discovery accepts only the active Windows installation', (t) => {
  const original = Object.getOwnPropertyDescriptor(process, 'platform')!
  const root = mkdtempSync(path.join(os.tmpdir(), 'Profile 日本語 '))
  Object.defineProperty(process, 'platform', { value: 'win32' })
  t.after(() => {
    Object.defineProperty(process, 'platform', original)
    rmSync(root, { recursive: true, force: true })
  })
  const dir = path.join(root, 'Programs', 'muse')
  const env = { UserProfile: root, LocalAppData: root, Path: '' }
  const version = '1.5.5-R11585.1'
  const exe = path.join(dir, `muse-bin-${version}.exe`)
  const state = path.join(dir, '.muse-version')

  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'muse.cmd'), 'exit 1')
  writeFileSync(exe, '')
  assert.equal(findAgentCli('muse-code', env), null)
  writeFileSync(state, '../another-file')
  assert.equal(findAgentCli('muse-code', env), null)
  writeFileSync(state, version + '\r\n')
  assert.equal(findAgentCli('muse-code', env), exe)
  writeFileSync(state, '1.6.0-R1')
  assert.equal(findAgentCli('muse-code', env), null)
})
