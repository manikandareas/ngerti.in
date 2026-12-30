import { lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'

import {
  claudeDesktopClis,
  envValue,
  executable,
  homeOf,
  windowsStoreClis,
} from './agent-cli-apps.ts'

import type { LocalAgentProvider } from './agent-cli.ts'

function fallbackDirs(home: string, env: NodeJS.ProcessEnv): string[] {
  if (process.platform === 'win32') {
    const appData = envValue(env, 'APPDATA') ?? path.join(home, 'AppData', 'Roaming')
    const localAppData = envValue(env, 'LOCALAPPDATA') ?? path.join(home, 'AppData', 'Local')

    return [
      path.join(home, '.local', 'bin'),
      // Grok Build's own installer (x.ai/cli/install.ps1), which leaves PATH alone.
      path.join(home, '.grok', 'bin'),
      path.join(appData, 'npm'),
      path.join(localAppData, 'Microsoft', 'WinGet', 'Links'),
      // Command aliases of Microsoft Store apps.
      path.join(localAppData, 'Microsoft', 'WindowsApps'),
    ]
  }

  return [
    path.join(home, '.local', 'bin'),
    path.join(home, '.claude', 'local'),
    // Grok Build's own installer (x.ai/cli/install.sh), which leaves PATH alone.
    path.join(home, '.grok', 'bin'),
    // OpenCode's own installer (opencode.ai/install), which only adds it to PATH in some shells.
    path.join(home, '.opencode', 'bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ]
}

/** The CLI a macOS desktop app ships inside itself. */
const MAC_APP_CLIS: Partial<Record<LocalAgentProvider, string[]>> = {
  codex: [
    path.join('ChatGPT.app', 'Contents', 'Resources', 'codex-cli', 'bin', 'codex'),
    path.join('Codex.app', 'Contents', 'Resources', 'codex'),
  ],
  opencode: [path.join('OpenCode.app', 'Contents', 'Resources', 'opencode-cli')],
}

/** The CLI a desktop app ships, for users without a separate installation on PATH. */
function appClis(provider: LocalAgentProvider, home: string, env: NodeJS.ProcessEnv): string[] {
  if (process.platform === 'darwin') {
    const apps = ['/Applications', path.join(home, 'Applications')]

    return (MAC_APP_CLIS[provider] ?? []).flatMap((inside) =>
      apps.map((dir) => path.join(dir, inside)),
    )
  }
  if (process.platform === 'win32' && provider === 'muse-code') {
    const local = envValue(env, 'LOCALAPPDATA') ?? path.join(home, 'AppData', 'Local')

    return [path.join(local, 'Programs', 'muse', 'muse.cmd')]
  }
  if (provider !== 'opencode') return []
  if (process.platform === 'win32') {
    const localAppData = envValue(env, 'LOCALAPPDATA') ?? path.join(home, 'AppData', 'Local')

    return [path.join(localAppData, 'Programs', 'OpenCode', 'resources', 'opencode-cli.exe')]
  }

  return ['/opt/OpenCode/resources/opencode-cli']
}

// Node cannot spawn .cmd files directly. Follow only the known package
// layouts, never commands or paths extracted from a script.
export function npmShimTarget(file: string): string {
  const modules = path.join(path.dirname(file), 'node_modules')
  const name = path.basename(file).toLowerCase()

  if (name === 'codex.cmd') {
    const root = path.join(modules, '@openai', 'codex')
    const leaf = path.join('@openai', 'codex-win32-x64')
    const packages = [path.join(root, 'node_modules', leaf), path.join(modules, leaf), root]

    for (const dir of packages)
      for (const bin of ['bin', 'codex']) {
        const target = path.join(dir, 'vendor', 'x86_64-pc-windows-msvc', bin, 'codex.exe')

        if (executable(target)) return target
      }
  }
  if (name === 'claude.cmd' || name === 'opencode.cmd') {
    const target =
      name === 'claude.cmd'
        ? path.join(modules, '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
        : path.join(modules, 'opencode-ai', 'bin', 'opencode.exe')

    if (executable(target)) return target
  }

  return file
}

/** Use the version selected by Muse's Windows installer. A partial install
 * must not open a sign-in or trigger a download during discovery. */
function installedMuse(launcher: string): string | null {
  const dir = path.dirname(launcher)
  const active = path.join(dir, '.muse-version')

  try {
    const info = lstatSync(active)
    if (!info.isFile() || info.size > 128) return null
    const version = readFileSync(active, 'utf8').trim()

    if (!/^\d+\.\d+\.\d+-R\d+(?:\.\d+)?$/u.test(version)) return null
    const target = path.join(dir, `muse-bin-${version}.exe`)

    return lstatSync(target).isFile() && executable(target) ? target : null
  } catch {
    return null
  }
}

/** The last CLI found inside a Microsoft Store app, which only an async lookup can find. */
const storeCli: Partial<Record<LocalAgentProvider, string>> = {}

/** The CLI a terminal would run, falling back to the installers' default locations and
 *  then to the copy a desktop app (Claude, ChatGPT) keeps for itself. */
export function findAgentCli(provider: LocalAgentProvider, env: NodeJS.ProcessEnv): string | null {
  const home = homeOf(env)
  const dirs = [
    ...(envValue(env, 'PATH') ?? '').split(path.delimiter).filter(Boolean),
    ...fallbackDirs(home, env),
    ...(provider === 'muse-code'
      ? [path.join(home, '.local', 'share', 'ngertiin', 'harnesses', 'muse', 'bin')]
      : []),
  ]
  const command =
    (
      { 'claude-code': 'claude', antigravity: 'agy', 'muse-code': 'muse' } as Record<string, string>
    )[provider] ?? provider
  const names = process.platform === 'win32' ? [`${command}.exe`, `${command}.cmd`] : [command]

  for (const file of [
    ...dirs.flatMap((dir) => names.map((name) => path.join(dir, name))),
    ...appClis(provider, home, env),
  ]) {
    if (!executable(file)) continue
    if (provider === 'muse-code' && path.basename(file).toLowerCase() === 'muse.cmd') {
      const target = installedMuse(file)

      if (target) return target
      continue
    }

    return npmShimTarget(file)
  }
  if (provider === 'claude-code') {
    const [desktop] = claudeDesktopClis(env)

    if (desktop) return desktop
  }
  const stored = storeCli[provider]

  return stored && executable(stored) ? stored : null
}

/** findAgentCli, after also looking inside the Microsoft Store apps on Windows. */
export async function locateAgentCli(
  provider: LocalAgentProvider,
  env: NodeJS.ProcessEnv,
): Promise<string | null> {
  const found = findAgentCli(provider, env)

  if (found || process.platform !== 'win32') return found
  const [store] = await windowsStoreClis(provider)

  if (store) storeCli[provider] = store

  return store ?? null
}
