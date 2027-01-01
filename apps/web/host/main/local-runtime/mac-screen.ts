// A Mac's own screen as a conversation's desktop. The bundle's mac-screen-host
// serves it as display 0 on a unix socket in the pool: ScreenCaptureKit and
// VideoToolbox H.264 over RFB with security None, so no Mac account is asked
// for; only the Mac's owner reaches it, through the authenticated relay, and
// the stream also refuses any viewer who is not the account signed in here. The
// host takes connections only from this process, exits a minute
// after its last viewer leaves or as soon as this process does, and opening the
// screen starts it again. It needs Screen Recording and Accessibility for
// Ngertiin. There is one screen, so one conversation holds it at a time. Its lock names that session
// the way a Box's pool does (desktop-session.mjs), and the stream touches it
// every minute while someone watches. Another conversation gets the screen only
// once nobody has watched it for IDLE_MS, when the lock is freed; a stream
// whose lock went to another session ends (vnc-stream.ts). A human viewer
// and Computer Use calls share the foreground input lease in this host.

import { spawn } from 'node:child_process'
import { lstatSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { connect } from 'node:net'
import path from 'node:path'

import { watchDesktops, withDesktopRequests } from './desktop-pool.ts'
import { VncStream } from './vnc-stream.ts'

import type { ChildProcess } from 'node:child_process'
import type { LocalRuntimeTunnelStatus } from './tunnel-protocol.ts'

const SCREEN = 0
const START_MS = 5_000
/** Three missed touches from vnc-stream.ts: nobody watches. */
const IDLE_MS = 3 * 60_000

const lockFile = (pool: string) => path.join(pool, `${String(SCREEN)}.lock`)

export function screenSocket(pool: string) {
  // The host inherits the runtime home. Absolute profile paths can exceed Darwin's sun_path.
  const directory = pool === path.join(process.cwd(), 'desktops') ? 'desktops' : pool

  return path.join(directory, `${String(SCREEN)}.sock`)
}

/**
 * The pool directory for this Mac's screen, or null on any other platform.
 * `changed` runs when the screen changes hands or goes idle.
 */
export function enableMacScreen(
  dataDir: string,
  changed: () => void,
  platform = process.platform,
): string | null {
  if (platform !== 'darwin') return null
  const pool = path.join(dataDir, 'desktops')

  watchDesktops(pool, changed)
  // A previous process may have exited abruptly, leaving its socket and display lock.
  const previous = readHolder(pool)

  if (previous)
    void listening(screenSocket(pool)).then((alive) => {
      if (!alive && readHolder(pool)?.since === previous.since) releaseDisplay(pool, previous.pid)
    })
  // Frees an idle lock; the watcher then reports the screen gone.
  setInterval(() => holder(pool), 60_000).unref()

  return pool
}

type DisplayLock = { sessionId: string; since: number; pid?: number }

function readHolder(pool: string): DisplayLock | undefined {
  try {
    return JSON.parse(readFileSync(lockFile(pool), 'utf8')) as DisplayLock
  } catch {
    return undefined
  }
}

function releaseDisplay(pool: string, pid?: number) {
  const current = readHolder(pool)

  if (!current || current.pid !== pid) return
  try {
    // A terminated host can leave its Unix socket behind. Only unlink this
    // host's socket, never an unrelated file or a replacement's display.
    const socket = screenSocket(pool)

    if (pid && lstatSync(socket, { throwIfNoEntry: false })?.isSocket())
      rmSync(socket, { force: true })
  } catch {
    // A socket cleanup failure must not keep the display reserved.
  }
  try {
    rmSync(lockFile(pool), { force: true })
  } catch {
    // A removed pool is already unavailable.
  }
}

/** The session holding the screen; a lock nobody has watched for IDLE_MS is freed. */
function holder(pool: string, now = Date.now()): string | undefined {
  try {
    if (now - statSync(lockFile(pool)).mtimeMs > IDLE_MS) {
      rmSync(lockFile(pool), { force: true })

      return undefined
    }

    return readHolder(pool)?.sessionId
  } catch {
    return undefined
  }
}

/** What the tunnel status says: the session holding the screen, and that it opens on request. */
export function macScreenStatus(pool: string, now = Date.now()) {
  const sessionId = holder(pool, now)

  return { desktops: sessionId ? [{ display: SCREEN, sessionId }] : [], desktopOpen: true }
}

function listening(socket: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = connect(socket)
    const done = (on: boolean) => {
      probe.destroy()
      resolve(on)
    }

    probe.once('connect', () => done(true))
    probe.once('error', () => done(false))
  })
}

let host: { pool: string; child: ChildProcess } | undefined
const starting = new Map<string, Promise<void>>()

/**
 * Starts the bundle's host for this screen unless one already listens; rejects with its reason.
 * `ownPermissions`: the host holds Screen Recording and Accessibility itself, not whoever started this process.
 */
export async function startHost(
  pool: string,
  binary: string,
  ownPermissions = false,
): Promise<void> {
  const pending = starting.get(pool)

  if (pending) return pending
  const ready = launchHost(pool, binary, ownPermissions)

  starting.set(pool, ready)
  try {
    await ready
  } finally {
    starting.delete(pool)
  }
}

async function launchHost(pool: string, binary: string, ownPermissions: boolean) {
  const socket = screenSocket(pool)

  if (await listening(socket)) return
  stopHost()
  const args = ownPermissions ? [socket, '--own-permissions'] : [socket]
  const child = spawn(binary, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''

  host = { pool, child }
  child.once('exit', () => {
    if (host?.child !== child) return
    host = undefined
    if (child.pid) releaseDisplay(pool, child.pid)
  })
  const collect = (chunk: Buffer) => {
    output += chunk.toString()
  }

  child.stdout?.on('data', collect)
  child.stderr?.on('data', collect)
  await new Promise<void>((resolve, reject) => {
    const deadline = setTimeout(
      () => finish(new Error('This Mac’s screen did not start in time.')),
      START_MS,
    )
    const exited = () =>
      finish(
        new Error(
          output.replace(/^mac-screen-host: /mu, '').trim() || 'This Mac’s screen could not start.',
        ),
      )
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      child.off('exit', exited)
      if (error) {
        if (host?.child === child) stopHost()
        reject(error)
      } else resolve()
    }
    const poll = () => {
      if (!settled) void listening(socket).then((on) => (on ? finish() : setTimeout(poll, 100)))
    }

    child.once('exit', exited)
    child.once('error', (error) => finish(error))
    poll()
  })
}

/** Stops the host this process started, when the app quits. */
export function stopHost(): void {
  if (!host) return
  const { pool, child } = host

  host = undefined
  if (child.pid) releaseDisplay(pool, child.pid)
  child.kill()
}

process.once('exit', stopHost)

/** Hands the screen to `sessionId` once its host runs and no other conversation watches it. */
export async function openMacScreen(
  pool: string,
  sessionId: string,
  start: () => Promise<void>,
): Promise<number> {
  await start()
  // Checked after starting, with nothing awaited before the write: two opens cannot both win.
  const held = holder(pool)

  if (held && held !== sessionId)
    throw new Error('This Mac’s screen is open in another agent. Close it there first.')
  const pid = host?.pool === pool ? host.child.pid : undefined

  writeFileSync(lockFile(pool), JSON.stringify({ sessionId, since: Date.now(), pid }), {
    mode: 0o600,
  })

  return SCREEN
}

/** The CLI's Mac screen host: the bundled binary, holding its own permissions, or e2e's stand-in. */
export function cliMacScreenHost(
  bundleRoot: string,
  owner: () => string | null,
  standIn = process.env.NGERTIIN_E2E_MAC_SCREEN_HOST,
) {
  return {
    binary: () => standIn || path.join(bundleRoot, 'mac-screen-host'),
    handOver: (human: boolean) =>
      console.log(human ? 'A viewer took the screen.' : 'The viewer let go.'),
    owner,
    ownPermissions: true,
  }
}

/** The tunnel's deps that show this Mac's screen: its stream, its open request, and its status. */
export function macScreenDeps(
  pool: string,
  status: () => LocalRuntimeTunnelStatus,
  host: {
    binary: () => string
    /** A viewer took the screen over (true) or handed it back (false): the Mac says so on screen. */
    handOver?: (human: boolean) => void
    /** The account signed in on this Mac: the only viewer its screen admits. */
    owner: () => string | null
    /** The CLI's: the host asks for its own permissions (see startHost). */
    ownPermissions?: boolean
    /** Asks whoever sits at this Mac for what the host needs; macOS shows no prompt the host itself asks for. */
    ask?: () => void
  },
  instances?: (request: unknown) => Promise<unknown>,
) {
  return {
    instances: withDesktopRequests(
      (sessionId) =>
        openMacScreen(pool, sessionId, () => {
          host.ask?.()

          return startHost(pool, host.binary(), host.ownPermissions)
        }),
      instances,
    ),
    connectVnc: () => new VncStream(pool, () => screenSocket(pool), host.handOver, host.owner),
    status: () => ({ ...status(), ...macScreenStatus(pool), desktopInputLease: true }),
  }
}
