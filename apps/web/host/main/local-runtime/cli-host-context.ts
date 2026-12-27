import { randomUUID } from 'node:crypto'
import { mkdirSync, read, readFileSync, readSync, writeFileSync, writeSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'

import { callJson, setTokenSource } from '../../agent/http.ts'
import { apiUrl } from '../../api-endpoint.ts'
import { dialBackend } from '../../backend-socket.ts'
import { CLIENT_VERSION_HEADER, CLIENT_VERSION_VALUE } from '../../client-version.ts'
import {
  defaultDeviceLabel,
  parseDeviceIdentity,
  readMachineKey,
  stableDeviceId,
} from '../device-identity-core.ts'

import { cliSessionToken, hostOwner, readCliConfig } from './cli-host-session.ts'
import { readBundle } from './config.ts'
import { enableDesktopPool } from './desktop-pool.ts'
import { deviceCredentialFor, tunnelUrlFor } from './device-credential.ts'

import type { DeviceIdentity } from '../device-identity-core.ts'

function takeJoinToken(desktop: { joinToken: string | null } | null) {
  const fromHost = process.env.NGERTIIN_JOIN_TOKEN?.trim()

  delete process.env.NGERTIIN_JOIN_TOKEN
  if (desktop) return desktop.joinToken ?? undefined
  if (fromHost) return fromHost
}

// Emit only a fixed milestone. Never write a bootstrap record, OS path or
// device credential to diagnostics.
function milestone(
  stage: 'entry' | 'record' | 'parent' | 'control_closed' | 'identity' | 'joined',
) {
  if (process.env.NGERTIIN_DESKTOP_STARTUP_TRACE === '1') {
    writeSync(2, `desktop.stage.${stage}\n`)
  }
}

// Rust's redirected stdin on Windows is a synchronous pipe. Read through
// the file descriptor on a worker, without assuming an overlapped pipe or
// waiting for EOF before returning the one-line bootstrap record.
async function* windowsControl(): AsyncGenerator<string> {
  let pending = Buffer.alloc(0)
  const buffer = Buffer.alloc(4096)
  let received = false
  for (;;) {
    // No other work can run before the parent supplies the identity.
    // Subsequent stop requests must leave the event loop free.
    const n = !received
      ? readSync(0, buffer, 0, buffer.length, null)
      : await new Promise<number>((resolve, reject) => {
          read(0, buffer, 0, buffer.length, null, (error, count) => {
            if (error) reject(error)
            else resolve(count)
          })
        })
    if (n === 0) return
    pending = Buffer.concat([pending, buffer.subarray(0, n)])
    if (pending.length > 32_768) throw new Error('Invalid desktop bootstrap record.')
    for (let end = pending.indexOf(10); end !== -1; end = pending.indexOf(10)) {
      const line = pending.subarray(0, end).toString('utf8')
      pending = pending.subarray(end + 1)
      received = true
      yield line
    }
  }
}

export async function openHostContext() {
  milestone('entry')
  const bundleRoot = process.env.NGERTIIN_LOCAL_RUNTIME_DIR ?? path.dirname(process.argv[1] ?? '.')
  const dataDir = process.env.NGERTIIN_AGENT_HOME ?? ''

  if (!dataDir) {
    console.error('NGERTIIN_AGENT_HOME is not set; run this through `ngertiin agent`.')
    process.exit(1)
  }

  // Tauri supplies a device join token through a private pipe. A packaged host
  // never picks up a login from the user's separate Ngertiin CLI.
  const isDesktop = process.env.NGERTIIN_DESKTOP_RUNTIME === '1'
  // A pipe inherited from this Tauri instance carries a single bootstrap
  // record, then only local stop requests. Closing it also detects parent exit
  // on Windows where process.ppid is not updated when the parent exits.
  const control =
    isDesktop && process.env.NGERTIIN_DESKTOP_CONTROL_PIPE === '1'
      ? process.platform === 'win32'
        ? windowsControl()
        : createInterface({ input: process.stdin, terminal: false, crlfDelay: Infinity })
      : null
  delete process.env.NGERTIIN_DESKTOP_CONTROL_PIPE
  const records = control?.[Symbol.asyncIterator]()
  const bootstrap = isDesktop
    ? records
      ? (await records.next()).value
      : readFileSync(0, 'utf8')
    : null
  if (isDesktop && !bootstrap) process.exit(1)
  milestone('record')
  const desktop = bootstrap
    ? (JSON.parse(bootstrap) as {
        userId: string
        joinToken: string | null
        parentPid: number
        mode?: 'bridge' | 'full_runtime'
        bridgeLocalFiles?: boolean
        controlUrl?: string
        controlToken?: string
      } | null)
    : null

  if (
    isDesktop &&
    (!desktop ||
      typeof desktop.userId !== 'string' ||
      !/^[\w-]{1,128}$/u.test(desktop.userId) ||
      process.ppid !== desktop.parentPid)
  )
    process.exit(1)
  milestone('parent')
  const bridgeMode =
    desktop?.mode === 'bridge' || process.env.NGERTIIN_DESKTOP_MODE === 'device_bridge'
  const bridgeLocalFiles = desktop
    ? desktop.bridgeLocalFiles === true
    : process.env.NGERTIIN_BRIDGE_LOCAL_FILES === '1'
  let desktopClosed: () => void = () => process.exit(1)

  let localStop: (() => void) | undefined
  let stopPending = false
  if (records) {
    void (async () => {
      for (;;) {
        const item = await records.next()
        if (item.done || item.value !== 'stop-input') break
        if (localStop) localStop()
        else stopPending = true
      }
      milestone('control_closed')
      desktopClosed()
    })().catch(() => {
      milestone('control_closed')
      desktopClosed()
    })
  } else if (desktop)
    setInterval(() => {
      if (process.ppid !== desktop.parentPid) desktopClosed()
    }, 1_000)

  function deviceIdentity(): DeviceIdentity {
    const file = path.join(dataDir, 'device-identity.json')

    try {
      const saved = parseDeviceIdentity(readFileSync(file, 'utf8'))

      if (saved) return saved
    } catch {
      // None yet.
    }
    const key = readMachineKey()
    const identity = {
      deviceId: key ? stableDeviceId(key, desktop ? 'desktop' : 'cli') : randomUUID(),
      label: defaultDeviceLabel(),
      createdAt: new Date().toISOString(),
    }

    mkdirSync(dataDir, { recursive: true })
    writeFileSync(file, JSON.stringify(identity), { mode: 0o600 })

    return identity
  }

  const device = deviceIdentity()
  milestone('identity')
  const bundle = () => readBundle(bundleRoot)
  // From `ngertiin agent` (the keychain trusts the CLI, not node); kept from the agents.
  const launchToken = process.env.NGERTIIN_SESSION_TOKEN || null

  delete process.env.NGERTIIN_SESSION_TOKEN

  const launch = {
    token: launchToken,
    keychainAccount: desktop ? undefined : readCliConfig()?.keychainAccount,
  }
  const currentToken = () => (desktop ? null : cliSessionToken(readCliConfig(), launch))

  // API calls go out with the session, read as above.
  setTokenSource(() => Promise.resolve(currentToken()))

  // e2e stands a fake Mac screen host in here (scripts/e2e/fake-mac-screen-host.mjs), on any computer.
  const e2eMacScreenHost = process.env.NGERTIIN_E2E_MAC_SCREEN_HOST
  // A Linux Box with Xvnc gives every session its own desktop (see desktop-session.mjs).
  const desktopPool = desktop || e2eMacScreenHost ? null : enableDesktopPool(bundleRoot, dataDir)
  const desktopWrapper = path.join(bundleRoot, 'desktop-session.mjs')

  if (desktopPool) console.log('Each session gets its own desktop on this computer.')
  if (!bridgeMode && !bundle()) {
    console.error(`No local runtime bundle at ${bundleRoot}.`)
    process.exit(1)
  }
  const deviceCredential = await deviceCredentialFor({
    dataDir,
    apiUrl: apiUrl(),
    label: device.label,
    joinToken: takeJoinToken(desktop),
    expectedUserId: desktop?.userId,
    mode: bridgeMode ? 'bridge' : 'full_runtime',
    headers: { [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE },
  })

  if (desktop && !deviceCredential) {
    console.error('The local runtime needs a device credential.')
    process.exit(1)
  }
  milestone('joined')
  const deviceId = deviceCredential?.deviceId ?? device.deviceId
  // Signed out or signed in again since (the token changed): the agents stop.
  const signedIn = deviceCredential ? null : currentToken()
  const resolved = deviceCredential
    ? { userId: deviceCredential.userId }
    : hostOwner(
        signedIn ? await callJson<{ id?: string }>('GET', '/auth/me').catch(() => null) : null,
      )

  if ('error' in resolved) {
    console.error(resolved.error)
    process.exit(1)
  }
  const owner = resolved.userId

  function connectBackend(reclaim: boolean) {
    const fresh = deviceCredential?.credential ?? currentToken()

    if (!fresh || (!deviceCredential && fresh !== signedIn)) throw new Error('Signed out')

    const headers = {
      authorization: `Bearer ${fresh}`,
      [CLIENT_VERSION_HEADER]: CLIENT_VERSION_VALUE,
    }

    return dialBackend(tunnelUrlFor(apiUrl(), deviceId, reclaim), headers)
  }

  return {
    bundleRoot,
    dataDir,
    desktop,
    bridgeMode,
    bridgeLocalFiles,
    device,
    bundle,
    currentToken,
    e2eMacScreenHost,
    desktopPool,
    desktopWrapper,
    deviceCredential,
    deviceId,
    signedIn,
    owner,
    connectBackend,
    onLocalStop: (handler: () => void) => {
      localStop = handler
      if (stopPending) handler()
    },
    onDesktopClosed: (handler: () => void) => {
      desktopClosed = handler
    },
  }
}
