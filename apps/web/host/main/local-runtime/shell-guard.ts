import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { envValue, executable } from './agent-cli-apps.ts'

type GuardLaunch = { bundle: { root: string }; openabHome: string; env?: NodeJS.ProcessEnv }
type GuardEnv = {
  BASH_ENV: string
  SHLVL: string
  ZDOTDIR: string
  SHELL?: string
  CLAUDE_CODE_GIT_BASH_PATH?: string
}

/** Never use the WSL shim shipped as System32/bash.exe. */
export function gitBash(env: NodeJS.ProcessEnv = process.env) {
  if (process.platform !== 'win32') return undefined
  const roots = ['ProgramFiles', 'ProgramFiles(x86)', 'ProgramW6432']
    .map((key) => envValue(env, key))
    .filter((root): root is string => !!root && path.isAbsolute(root))
    .map((dir) => path.join(dir, 'Git'))
  const local = envValue(env, 'LOCALAPPDATA')
  if (local && path.isAbsolute(local)) roots.push(path.join(local, 'Programs', 'Git'))
  for (const bin of (envValue(env, 'PATH') ?? '').split(path.delimiter)) {
    if (path.isAbsolute(bin) && executable(path.join(bin, 'git.exe'))) roots.push(path.dirname(bin))
  }
  return roots.map((root) => path.join(root, 'bin', 'bash.exe')).find(executable)
}

/**
 * The conversation token in the spawn-time env expires after a day. Every shell an
 * agent runs re-reads the current one from OPENAB_CREDENTIALS_DIR through the
 * runtime image's guard: bash through BASH_ENV, zsh (Codex on macOS) through
 * $ZDOTDIR/.zshenv. Claude Code gives its shell a socket for stdin, and a top-level
 * bash with one is a "remote shell" that skips BASH_ENV; SHLVL makes it nested, as
 * in a terminal. An app launched from the Dock or a service starts without it.
 */
export function shellGuardEnv(launch: GuardLaunch): GuardEnv {
  const bash = gitBash(launch.env)
  const guard = path.join(launch.bundle.root, 'runtime-guard.sh')
  return {
    ...(bash ? { SHELL: bash, CLAUDE_CODE_GIT_BASH_PATH: bash } : {}),
    BASH_ENV: process.platform === 'win32' ? guard.replaceAll('\\', '/') : guard,
    SHLVL: '1',
    ZDOTDIR: path.join(launch.openabHome, 'zsh'),
  }
}

/** Written at every start, not bundled: the packaged app drops dotfiles. */
export function writeZshenv(launch: GuardLaunch): void {
  if (process.platform === 'win32') return
  const { BASH_ENV, ZDOTDIR } = shellGuardEnv(launch)

  mkdirSync(ZDOTDIR, { recursive: true, mode: 0o700 })
  writeFileSync(path.join(ZDOTDIR, '.zshenv'), `. '${BASH_ENV.replaceAll("'", "'\\''")}'\n`, {
    mode: 0o600,
  })
}
