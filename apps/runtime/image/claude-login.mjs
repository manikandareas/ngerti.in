// Run through OpenAB's operator-gated `_openab/runtime/login`. stdout is a private
// NDJSON protocol, never pod logs. stdin carries the `code#state` the user pastes back
// (`_openab/runtime/login/input`). The credential stays in this container's
// `~/.claude/.credentials.json`, where the agent reads it; no frame carries it.
import { execFile, spawn } from 'node:child_process'
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { stripVTControlCharacters } from 'node:util'

const AUTHORIZE_HOSTS = new Set(['claude.com', 'claude.ai'])
const CODE_LINE = /^[\w.~-]{1,2048}#[\w.~-]{1,512}$/u
/** Legacy one-year token file retired in favor of standard `claude auth login --claudeai`. */
const LEGACY_LONG_LIVED_TOKEN_FILE = '.ngertiin-oauth-token.json'

/** Best-effort cleanup of any leftover legacy setup-token file on sign-in or sign-out. */
function removeLegacyLongLivedToken(configDir) {
  try {
    rmSync(join(configDir, LEGACY_LONG_LIVED_TOKEN_FILE), { force: true })
  } catch {
    /* Already gone or directory does not exist yet. */
  }
}

export function authorizeUrl(output) {
  // `auth login` prints "visit: <url>"; `setup-token` prints the URL on a line of its own.
  for (const [candidate] of stripVTControlCharacters(output).matchAll(/https:\/\/\S+/gu)) {
    try {
      const url = new URL(candidate)

      if (AUTHORIZE_HOSTS.has(url.hostname) && url.pathname.endsWith('/oauth/authorize'))
        return url.href
    } catch {
      /* Not a URL; keep looking. */
    }
  }

  return null
}

export function isAuthorizationCode(line) {
  return CODE_LINE.test(line)
}

/**
 * What a line on stdin asks for while the account sign-in waits: an Anthropic API key to sign
 * in with instead, or removing the key this runtime uses.
 */
export function loginChoice(line) {
  const text = String(line).trim()
  if (/^sk-ant-[\w-]{20,400}$/u.test(text)) return { apiKey: text }
  if (text === 'sign-out') return { signOut: true }
  return null
}

/**
 * An API key lives where Claude Code itself reads one: `env.ANTHROPIC_API_KEY` in the user
 * settings of this runtime's own CLAUDE_CONFIG_DIR. It outranks an account sign-in.
 */
function updateSettings(configDir, change) {
  const file = join(configDir, 'settings.json')
  let settings = {}

  try {
    settings = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    // Never replace settings this cannot read; only a missing file starts empty.
    if (error.code !== 'ENOENT') throw error
  }
  const env = { ...settings.env }

  if (!change(env)) return
  const next = { ...settings, env }

  if (Object.keys(env).length === 0) delete next.env
  const temporary = `${file}.${process.pid}.tmp`

  mkdirSync(configDir, { recursive: true, mode: 0o700 })
  writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 })
  chmodSync(temporary, 0o600)
  renameSync(temporary, file)
}

export function storeApiKey(configDir, key) {
  updateSettings(configDir, (env) => {
    env.ANTHROPIC_API_KEY = key
    return true
  })
}

export function removeApiKey(configDir) {
  updateSettings(configDir, (env) => delete env.ANTHROPIC_API_KEY && true)
}

/** Claude's own answer to whether this environment is signed in. */
function signedIn(executable, args, env) {
  return new Promise((resolve) => {
    execFile(
      executable,
      [...args, 'auth', 'status', '--json'],
      { env, timeout: 15_000 },
      (_error, stdout) => {
        try {
          resolve(JSON.parse(stdout).loggedIn === true)
        } catch {
          resolve(false)
        }
      },
    )
  })
}

class LoginError extends Error {
  constructor(reason) {
    super(reason)
    this.reason = reason
  }
}

/**
 * Everything that decides where the login lands is a parameter: `home` and
 * `configDir` (a Box or a desktop's local agent has its own) come from the caller,
 * never from this process's environment. Only the CLI entrypoint below reads env, so
 * a test that passes a temp `home` can never touch the real login of the machine it
 * runs on.
 */
export async function runClaudeLogin({
  executable = 'claude',
  args = [],
  home,
  configDir = join(home, '.claude'),
  secureStorageConfigDir,
  user,
  input = process.stdin,
  emit = (frame) => process.stdout.write(`${JSON.stringify(frame)}\n`),
  signal,
}) {
  // Not the gateway's environment: no transport keys, and no CLAUDE_CODE_OAUTH_TOKEN,
  // which would shadow the login this writes. USER names the macOS Keychain account the
  // login is stored under; without it Claude stores it where the agent never looks.
  const env = {
    HOME: home,
    PATH: process.env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
    TERM: 'dumb',
    CLAUDE_CONFIG_DIR: configDir,
    ...(secureStorageConfigDir !== undefined
      ? { CLAUDE_SECURESTORAGE_CONFIG_DIR: secureStorageConfigDir }
      : {}),
    ...(user ? { USER: user, LOGNAME: user } : {}),
  }
  const child = spawn(executable, [...args, 'auth', 'login', '--claudeai'], {
    env,
    stdio: ['pipe', 'pipe', 'ignore'],
    detached: process.platform !== 'win32',
  })
  const lines = createInterface({ input })
  let output = ''
  let announced = false
  let failure
  let choice

  const stop = (reason) => {
    failure ??= new LoginError(reason)
    if (!child.pid) return
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {
      /* Already gone. */
    }
  }

  child.stdin.on('error', () => stop('failed'))
  child.stdout.on('data', (chunk) => {
    if (announced) return
    output = (output + chunk.toString()).slice(-65_536)
    const url = authorizeUrl(output)

    if (url) {
      announced = true
      emit({ type: 'authorize', url })
    }
  })
  lines.on('line', (line) => {
    const code = line.trim()

    if (isAuthorizationCode(code)) child.stdin.write(`${code}\n`)
    else if (!choice && (choice = loginChoice(code) ?? undefined)) {
      // A key or a sign-out replaces the account sign-in that is waiting.
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        /* Already gone. */
      }
    }
  })
  // A gateway that cannot relay input hands this process /dev/null, which ends at once;
  // the code the user pastes could then never arrive.
  lines.on('close', () => {
    // A key or a sign-out may be the last line it sends.
    if (!choice) stop('input_unavailable')
  })

  try {
    const code = await new Promise((resolve) => {
      const timeout = setTimeout(() => stop('failed'), 15 * 60_000)

      signal?.addEventListener('abort', () => stop('failed'), { once: true })
      child.once('error', () => stop('failed'))
      child.once('close', (exitCode) => {
        clearTimeout(timeout)
        resolve(exitCode)
      })
    })

    if (failure) throw failure
    if (choice?.signOut) {
      removeApiKey(configDir)
      removeLegacyLongLivedToken(configDir)
      emit({ type: 'signedOut' })

      return
    }
    if (choice?.apiKey) {
      storeApiKey(configDir, choice.apiKey)
      removeLegacyLongLivedToken(configDir)
      if (!(await signedIn(executable, args, env))) throw new LoginError('failed')
      emit({ type: 'authenticated' })

      return
    }
    if (code !== 0) throw new LoginError('failed')
    // The account just signed in replaces a key, which would otherwise outrank it.
    removeApiKey(configDir)
    removeLegacyLongLivedToken(configDir)
    if (!(await signedIn(executable, args, env))) {
      // The same check the agent's host runs, with the same environment, on every platform.
      throw new LoginError('failed')
    }
    emit({ type: 'authenticated' })
  } finally {
    lines.removeAllListeners('close')
    lines.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const controller = new AbortController()

  for (const event of ['SIGTERM', 'SIGINT']) process.once(event, () => controller.abort())
  process.stdout.on('error', () => controller.abort())
  // The Desktop's own sign-in for this computer: the key on stdin, or a sign-out.
  const configDir =
    process.env.CLAUDE_CONFIG_DIR || join(process.env.HOME ?? '/home/node', '.claude')

  try {
    if (process.argv.includes('--long-lived')) {
      throw new LoginError('failed')
    } else if (process.argv.includes('--sign-out')) {
      removeApiKey(configDir)
      removeLegacyLongLivedToken(configDir)
      process.stdout.write(`${JSON.stringify({ type: 'signedOut' })}\n`)
    } else if (process.argv.includes('--api-key')) {
      const line = await new Promise((resolve) => {
        const lines = createInterface({ input: process.stdin })
        lines.once('line', (value) => {
          resolve(value)
          lines.close()
        })
        lines.once('close', () => resolve(''))
      })
      const key = loginChoice(line)?.apiKey

      if (!key) throw new LoginError('failed')
      storeApiKey(configDir, key)
      removeLegacyLongLivedToken(configDir)
      process.stdout.write(`${JSON.stringify({ type: 'authenticated' })}\n`)
    } else
      // The only place the environment is read: the runtime's own home and config dir.
      await runClaudeLogin({
        executable: process.env.CLAUDE_CODE_EXECUTABLE || 'claude',
        home: process.env.HOME ?? '/home/node',
        configDir: process.env.CLAUDE_CONFIG_DIR || undefined,
        secureStorageConfigDir: process.env.CLAUDE_SECURESTORAGE_CONFIG_DIR,
        user: process.env.USER || process.env.LOGNAME,
        signal: controller.signal,
      })
  } catch (error) {
    // Provider output can contain sensitive values; report only a fixed reason.
    const reason = error instanceof LoginError ? error.reason : 'failed'

    process.stdout.write(`${JSON.stringify({ type: 'error', reason })}\n`)
    process.exitCode = 1
  }
}
