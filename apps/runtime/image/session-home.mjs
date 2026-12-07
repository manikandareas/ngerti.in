import { spawn as ngertiinSpawn } from 'node:child_process'
import { createHash as ngertiinHomeHash } from 'node:crypto'
import {
  mkdirSync as ngertiinMkdir,
  readFileSync as ngertiinReadFile,
  lstatSync as ngertiinLstat,
  symlinkSync as ngertiinSymlink,
  utimesSync as ngertiinUtimes,
  writeFileSync as ngertiinWriteFile,
} from 'node:fs'
import { homedir as ngertiinHostHome, userInfo as ngertiinAccount } from 'node:os'
import { join as ngertiinJoin, delimiter as ngertiinPathDelimiter } from 'node:path'

import { providerSlotAdapterEnv } from './provider-slot.mjs'

// Configuration isolation, not a filesystem security boundary: sessions still
// run as the same OS user. Never mutate process.env or copy ambient credentials.
// Use the conversation ID, not the ACP process/turn ID, so load/resume and token
// refresh keep the same home. Hash it so metadata cannot supply a filesystem path.
// A teammate's turns in someone else's conversation (NGERTIIN_SESSION_ACTOR) get a
// home of their own, so neither side picks up the other's CLI logins.
export function ngertiinSessionHomeEnv(sessionEnv = {}, runtimeEnv = process.env) {
  const id = sessionEnv.NGERTIIN_SESSION_ID
  if (typeof id !== 'string' || !id.trim()) {
    if (sessionEnv.NGERTIIN_TOKEN || sessionEnv.NGERTIIN_TEAM_ID)
      throw new Error('Ngertiin sessions require NGERTIIN_SESSION_ID for CLI configuration isolation')
    return {} // Ordinary ACP clients without a Ngertiin conversation keep their defaults.
  }
  const runtimeHome = runtimeEnv.HOME || runtimeEnv.USERPROFILE || ngertiinHostHome()
  const root = ngertiinJoin(runtimeHome, '.ngertiin', 'session-homes')
  const hash = (value) => ngertiinHomeHash('sha256').update(value).digest('hex')
  // <conversation> for the owner, <conversation>.<actor> for a teammate, so
  // reclaiming a conversation finds every home it left from its ID alone.
  const actor = sessionEnv.NGERTIIN_SESSION_ACTOR
  const name = typeof actor === 'string' && actor ? `${hash(id)}.${hash(actor)}` : hash(id)
  const home = ngertiinJoin(root, name)
  for (const dir of [root, home]) {
    ngertiinMkdir(dir, { recursive: true, mode: 0o700 })
    if (!ngertiinLstat(dir).isDirectory()) throw new Error('Session home must be a directory')
  }
  ngertiinKeepSessionHome(root, home)
  // macOS finds the login Keychain through HOME, so without this a session has
  // none and every Keychain user (Chrome, for one) raises "Keychain Not Found".
  // OS credential stores stay shared. Link the account's own Keychains, which is
  // where they live whatever HOME the runtime itself was given.
  if (process.platform === 'darwin') {
    ngertiinMkdir(ngertiinJoin(home, 'Library'), { recursive: true, mode: 0o700 })
    let loginHome
    try {
      loginHome = ngertiinAccount().homedir
    } catch (error) {
      if (error.info?.code !== 'ENOENT') throw error
      loginHome = ngertiinHostHome()
    }
    try {
      ngertiinSymlink(
        ngertiinJoin(loginHome, 'Library', 'Keychains'),
        ngertiinJoin(home, 'Library', 'Keychains'),
      )
    } catch (error) {
      if (error.code !== 'EEXIST') throw error // Already linked, or a Keychain made here.
    }
  }
  const config = ngertiinJoin(home, '.config')
  // pnpm 9 and 10 read the store from this rc, pnpm 11 from pnpm_config_store_dir.
  // npm_config_store_dir would reach 9 and 10 too, but npm 11 warns about it on every command.
  const pnpmStore = ngertiinJoin(runtimeHome, '.local', 'share', 'pnpm', 'store')
  try {
    ngertiinMkdir(ngertiinJoin(config, 'pnpm'), { recursive: true, mode: 0o700 })
    ngertiinWriteFile(ngertiinJoin(config, 'pnpm', 'rc'), `store-dir=${pnpmStore}\n`, {
      flag: 'wx',
      mode: 0o600,
    })
  } catch (error) {
    // A session's own rc wins, and a cache setting never stops a session from starting.
    if (error.code !== 'EEXIST')
      process.stderr.write(`ngertiin: could not share the pnpm store: ${error.message}\n`)
  }
  // Gradle has no setting for its caches alone, and gradle.properties beside them can
  // hold repository credentials, so only caches/ is linked. Gradle locks inside it.
  try {
    const gradleCaches = ngertiinJoin(runtimeHome, '.gradle', 'caches')
    ngertiinMkdir(gradleCaches, { recursive: true, mode: 0o700 })
    ngertiinMkdir(ngertiinJoin(home, '.gradle'), { recursive: true, mode: 0o700 })
    ngertiinSymlink(gradleCaches, ngertiinJoin(home, '.gradle', 'caches'), 'junction')
  } catch (error) {
    // Already linked, or caches this home made before they were shared.
    if (error.code !== 'EEXIST')
      process.stderr.write(`ngertiin: could not share the Gradle caches: ${error.message}\n`)
  }
  return {
    HOME: home,
    USERPROFILE: home,
    APPDATA: ngertiinJoin(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: ngertiinJoin(home, 'AppData', 'Local'),
    XDG_CONFIG_HOME: config,
    XDG_CACHE_HOME: ngertiinJoin(home, '.cache'),
    // Only these content-addressed, concurrency-safe caches are shared, so each
    // conversation stops re-downloading and rebuilding the same artifacts. Other
    // tools keep login state under XDG_CACHE_HOME, so that stays per conversation.
    GOCACHE: ngertiinJoin(runtimeHome, '.cache', 'go-build'),
    GOMODCACHE: ngertiinJoin(runtimeHome, 'go', 'pkg', 'mod'),
    BUN_INSTALL_CACHE_DIR: ngertiinJoin(runtimeHome, '.bun', 'install', 'cache'),
    PLAYWRIGHT_BROWSERS_PATH: ngertiinJoin(runtimeHome, '.cache', 'ms-playwright', 'browsers'),
    PIP_CACHE_DIR: ngertiinJoin(runtimeHome, '.cache', 'pip'),
    UV_CACHE_DIR: ngertiinJoin(runtimeHome, '.cache', 'uv'),
    npm_config_cache: ngertiinJoin(runtimeHome, '.npm'),
    pnpm_config_store_dir: pnpmStore,
    XDG_DATA_HOME: ngertiinJoin(home, '.local', 'share'),
    XDG_STATE_HOME: ngertiinJoin(home, '.local', 'state'),
    CLOUDSDK_CONFIG: ngertiinJoin(config, 'gcloud'),
    GH_CONFIG_DIR: ngertiinJoin(config, 'gh'),
    AWS_SHARED_CREDENTIALS_FILE: ngertiinJoin(home, '.aws', 'credentials'),
    AWS_CONFIG_FILE: ngertiinJoin(home, '.aws', 'config'),
    KUBECONFIG: ngertiinJoin(home, '.kube', 'config'),
    AZURE_CONFIG_DIR: ngertiinJoin(home, '.azure'),
    DOCKER_CONFIG: ngertiinJoin(home, '.docker'),
    GIT_CONFIG_GLOBAL: ngertiinJoin(home, '.gitconfig'),
    GIT_CONFIG_NOSYSTEM: '1',
    NPM_CONFIG_USERCONFIG: ngertiinJoin(home, '.npmrc'),
    GNUPGHOME: ngertiinJoin(home, '.gnupg'),
    PATH: [ngertiinJoin(home, '.local', 'bin'), runtimeEnv.PATH]
      .filter(Boolean)
      .join(ngertiinPathDelimiter),
    NGERTIIN_SESSION_HOME: home,
  }
}

// Claude's own login/session store belongs to the runtime. Pin its location
// before giving the SDK child (and its shell tools) the conversation's HOME.
export function ngertiinClaudeSessionEnv(
  env,
  sessionEnv,
  runtimeEnv = process.env,
  now = Date.now(),
) {
  const slotId =
    typeof sessionEnv?.NGERTIIN_PROVIDER_CONNECTION_ID === 'string' &&
    sessionEnv.NGERTIIN_PROVIDER_CONNECTION_ID.trim()
      ? sessionEnv.NGERTIIN_PROVIDER_CONNECTION_ID.trim()
      : undefined
  const slotEnv = slotId ? providerSlotAdapterEnv('claude-code', slotId, runtimeEnv) : undefined
  const configDir =
    slotEnv?.CLAUDE_CONFIG_DIR ||
    runtimeEnv.CLAUDE_CONFIG_DIR ||
    ngertiinJoin(runtimeEnv.HOME || runtimeEnv.USERPROFILE || ngertiinHostHome(), '.claude')
  // A token already in the environment was set on purpose and wins. Every spawn gets
  // it, a session-less one (the model probe) too, or that one would refresh the old login.
  const token =
    slotId || runtimeEnv.CLAUDE_CODE_OAUTH_TOKEN ? null : ngertiinLongLivedToken(configDir, now)
  const withToken =
    token && !ngertiinClaudeApiKeyConfigured(configDir)
      ? { ...env, CLAUDE_CODE_OAUTH_TOKEN: token }
      : env
  const isolated = ngertiinSessionHomeEnv(sessionEnv, runtimeEnv)
  if (!isolated.HOME) return slotEnv ? { ...withToken, CLAUDE_CONFIG_DIR: configDir } : withToken
  return { ...withToken, CLAUDE_CONFIG_DIR: configDir, ...isolated }
}

function ngertiinClaudeApiKeyConfigured(configDir) {
  try {
    const settings = JSON.parse(ngertiinReadFile(ngertiinJoin(configDir, 'settings.json'), 'utf8'))
    return (
      typeof settings?.env?.ANTHROPIC_API_KEY === 'string' &&
      Boolean(settings.env.ANTHROPIC_API_KEY)
    )
  } catch {
    return false
  }
}

// The one-year token claude-login.mjs --long-lived stores. It never refreshes, so
// sessions starting together cannot spend a refresh token another one still holds.
// Read at every session start: a new sign-in reaches the next session, and a lapsed
// token falls back to the runtime's ordinary login, if it still has one.
export function ngertiinLongLivedToken(configDir, now = Date.now()) {
  try {
    const record = JSON.parse(
      ngertiinReadFile(ngertiinJoin(configDir, '.ngertiin-oauth-token.json'), 'utf8'),
    )
    if (typeof record.token !== 'string' || !record.token) return null
    return Date.parse(record.expiresAt) > now ? record.token : null
  } catch {
    return null
  }
}

// Homes are never removed when a conversation ends, so a runtime sweeps the
// ones nobody has used for a week. It runs here because creating homes is what
// fills the disk, and every runtime (cloud image, Desktop, CLI host) creates
// them through this module. A woken conversation whose home was swept gets a
// fresh one from ngertiinSessionHomeEnv, without its old CLI logins.
const NGERTIIN_SWEEP_EVERY_MS = 60 * 60 * 1000
const ngertiinLiveHomes = new Set()
let ngertiinHomeHeartbeat
let ngertiinSweepCheckedAt = 0

function ngertiinTouchHome(home) {
  const now = new Date()
  try {
    ngertiinUtimes(home, now, now)
  } catch {
    /* Gone or unwritable; the sweep keeps a home it cannot judge. */
  }
}

// The lease: while this process lives, the homes it handed out stay fresh.
function ngertiinKeepSessionHome(root, home) {
  ngertiinTouchHome(home)
  ngertiinLiveHomes.add(home)
  ngertiinHomeHeartbeat ??= setInterval(
    () => ngertiinLiveHomes.forEach(ngertiinTouchHome),
    NGERTIIN_SWEEP_EVERY_MS,
  )
  ngertiinHomeHeartbeat.unref?.()
  if (Date.now() - ngertiinSweepCheckedAt < NGERTIIN_SWEEP_EVERY_MS) return
  ngertiinSweepCheckedAt = Date.now()
  // Without /proc, ps or lsof nothing can tell a home is in use, so Windows keeps them.
  if (process.platform !== 'linux' && process.platform !== 'darwin') return
  const stamp = ngertiinJoin(root, '.sweep')
  try {
    if (Date.now() - ngertiinLstat(stamp).mtimeMs < NGERTIIN_SWEEP_EVERY_MS) return
  } catch {
    /* First sweep on this runtime. */
  }
  try {
    ngertiinWriteFile(stamp, '')
  } catch {
    return
  }
  // Its own process at the lowest CPU and IO priority, so a shared machine does
  // not slow down. Only PATH (and Electron's run-as-Node switch) is passed on.
  const node = [process.execPath, '-e', `(${ngertiinSweepSessionHomes})(process.argv[1])`, root]
  const env = { PATH: process.env.PATH ?? '/usr/bin:/bin' }
  if (process.env.ELECTRON_RUN_AS_NODE) env.ELECTRON_RUN_AS_NODE = process.env.ELECTRON_RUN_AS_NODE
  const start = (argv, fallback) => {
    const child = ngertiinSpawn(argv[0], argv.slice(1), { env, detached: true, stdio: 'ignore' })
    child.once('error', () => fallback && start(fallback))
    child.unref()
  }
  const low =
    process.platform === 'linux' ? ['ionice', '-c3', 'nice', '-n19'] : ['taskpolicy', '-b']
  start([...low, ...node], node)
}

// Self-contained (its source is run as the sweep process): removes the direct
// children of `root` named like a session home that no process uses and
// where nothing in the tree changed within `idleMs`.
export async function ngertiinSweepSessionHomes(root, options = {}) {
  const fs = await import('node:fs/promises')
  const path = await import('node:path')
  const os = await import('node:os')
  const { execFile } = await import('node:child_process')
  const { randomUUID } = await import('node:crypto')
  const { now = Date.now(), idleMs = 7 * 24 * 60 * 60 * 1000, pauseMs = 20 } = options
  const cutoff = now - idleMs
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  try {
    os.setPriority(19)
  } catch {
    /* Already as low as allowed. */
  }
  const run = (command, args) =>
    new Promise((resolve) =>
      execFile(command, args, { maxBuffer: 64 << 20 }, (error, out) =>
        resolve(error && !out ? null : out),
      ),
    )
  // The HOME and working directory of every process of this user, as text;
  // null when they cannot be listed, which keeps every home.
  const processes = async () => {
    if (process.platform === 'linux') {
      const seen = []
      for (const pid of await fs.readdir('/proc')) {
        if (!/^\d+$/.test(pid)) continue
        const env = await fs.readFile(`/proc/${pid}/environ`, 'utf8').catch(() => '')
        const cwd = await fs.readlink(`/proc/${pid}/cwd`).catch(() => '')
        seen.push(...env.split('\0').filter((item) => item.startsWith('HOME=')), `CWD=${cwd}`)
      }
      return seen.join('\n')
    }
    const uid = String(os.userInfo().uid)
    const env = await run('ps', ['-E', '-ww', '-o', 'command=', '-U', uid])
    const cwd = await run('lsof', ['-a', '-u', uid, '-d', 'cwd', '-Fn'])
    if (env === null || cwd === null) return null
    const cwds = cwd.split('\n').filter((line) => line.startsWith('n'))
    return `${env}\n${cwds.map((line) => `CWD=${line.slice(1)}`).join('\n')}`
  }
  // Working directories are reported resolved (macOS's /var is /private/var),
  // HOME as it was given, so both spellings of the root are checked. Prefix
  // matches: a sibling sharing the prefix is kept too, which is always safe.
  const roots = [root, await fs.realpath(root).catch(() => root)]
  const used = (seen, dir, home) =>
    seen === null ||
    roots.some((at) =>
      [`HOME=${home}`, `CWD=${home}`, `CWD=${dir}`].some((item) =>
        seen.includes(item.replace(root, () => at)),
      ),
    )
  // Everything removed must sit on the root's own filesystem: a home holding
  // a mount (bind mount, volume, disk image, network share) is kept whole.
  const dev = (await fs.lstat(root).catch(() => null))?.dev
  // True when anything in the tree changed after the cutoff, cannot be read,
  // or is on another filesystem.
  const fresh = async (dir) => {
    for (const stack = [dir]; stack.length;) {
      const at = stack.pop()
      const stat = await fs.lstat(at).catch(() => null)
      if (!stat) continue
      if (stat.mtimeMs > cutoff || stat.dev !== dev) return true
      if (!stat.isDirectory()) continue
      const names = await fs.readdir(at).catch(() => null)
      if (!names) return true
      stack.push(...names.map((name) => path.join(at, name)))
    }
    return false
  }
  // Never follows a symlink: a link is removed, not what it points to. A mount
  // that appeared since the check stops the removal before anything in it.
  let count = 0
  const remove = async (at) => {
    const stat = await fs.lstat(at).catch(() => null)
    if (!stat) return
    if (stat.dev !== dev) throw new Error(`${at} is on another filesystem`)
    if (stat.isDirectory()) {
      await fs.chmod(at, 0o700).catch(() => {})
      for (const name of await fs.readdir(at)) await remove(path.join(at, name))
      await fs.rmdir(at)
    } else await fs.unlink(at)
    if (++count % 200 === 0) await sleep(pauseMs)
  }
  // <sha256(session)>[.<sha256(actor)>], or one a reclaim left set aside.
  const homeName = /^[0-9a-f]{64}(\.[0-9a-f]{64})?(\.reclaim-\d+-[0-9a-f-]+)?$/
  const removed = []
  for (const entry of await fs.readdir(root, { withFileTypes: true }).catch(() => [])) {
    // Dirent types come from lstat, so a symlink named like a home is skipped.
    if (!entry.isDirectory() || !homeName.test(entry.name)) continue
    const dir = path.join(root, entry.name)
    const home = path.join(root, entry.name.replace(/\.reclaim-.*$/, ''))
    try {
      if ((await fresh(dir)) || used(await processes(), dir, home)) continue
      // Set aside, then look again: a session that starts now gets a fresh
      // home, and one that started during the scan keeps this one.
      const aside = dir === home ? `${home}.reclaim-${Date.now()}-${randomUUID()}` : dir
      if (aside !== dir) await fs.rename(dir, aside)
      const stat = await fs.lstat(aside)
      if (!stat.isDirectory() || stat.mtimeMs > cutoff || used(await processes(), aside, home)) {
        // Not over a home a session has created since: this one stays aside
        // and is judged again by the next sweep.
        if (aside !== dir && !(await fs.lstat(dir).catch(() => null)))
          await fs.rename(aside, dir).catch(() => {})
        continue
      }
      await remove(aside)
      removed.push(entry.name)
    } catch {
      /* Taken by another sweep, or partly removed; the next sweep retries. */
    }
    await sleep(pauseMs)
  }
  return removed
}
