// The headless Chromium behind `ngertiin agent`'s `local_browser` (cli-browser.ts), and its
// debugging pipe: JSON messages ended by NUL on fds 3 and 4, so no port is opened.

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { envValue, executable as isExecutable } from './agent-cli-apps.ts'

import type { RecordedTab } from './browser-recording.ts'
import type { Readable, Writable } from 'node:stream'

/** The browser's ends of its debugging pipe, and its lifetime. */
export type Browser = { read: Readable; write: Writable; exited: Promise<void> }
type Message = {
  id?: number
  method?: string
  params?: Record<string, unknown>
  sessionId?: string
  result?: unknown
  error?: { message: string }
}
export type Listener = (method: string, params: Record<string, unknown>, sessionId?: string) => void

/** Request events without response bodies, which would cost the page's process memory. */
export const NO_BODIES = { maxTotalBufferSize: 0, maxResourceBufferSize: 0 }

const NAMES = [
  'google-chrome-stable',
  'google-chrome',
  'chromium',
  'chromium-browser',
  'microsoft-edge-stable',
  'microsoft-edge',
]
const MAC_BROWSERS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
]

/** One debugging connection: commands answered by id, events to the listeners. */
export class Cdp {
  readonly listeners = new Set<Listener>()
  private readonly pending = new Map<
    number,
    { resolve: (v: never) => void; reject: (e: Error) => void }
  >()
  private next = 0
  private ended = false
  private buffer = ''

  private readonly browser: Browser

  constructor(browser: Browser) {
    this.browser = browser
    browser.read.setEncoding('utf8')
    browser.read.on('data', (chunk: string) => {
      const parts = (this.buffer + chunk).split('\0')

      this.buffer = parts.pop() ?? ''
      for (const part of parts) {
        let message: Message

        try {
          message = JSON.parse(part) as Message
        } catch {
          continue // Not a message; the next one still is.
        }
        this.receive(message)
      }
    })
  }

  send<T>(method: string, params: object = {}, sessionId?: string): Promise<T> {
    if (this.ended) return Promise.reject(new Error('The browser exited.'))
    const id = ++this.next

    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.browser.write.write(`${JSON.stringify({ id, method, params, sessionId })}\0`)
    })
  }

  end(): void {
    this.ended = true
    this.listeners.clear()
    for (const { reject } of this.pending.values()) reject(new Error('The browser exited.'))
    this.pending.clear()
  }

  private receive(message: Message): void {
    const waiting = message.id === undefined ? undefined : this.pending.get(message.id)

    if (waiting) {
      this.pending.delete(message.id!)
      if (message.error) waiting.reject(new Error(message.error.message))
      else waiting.resolve(message.result as never)
    } else if (message.method)
      for (const listener of this.listeners)
        listener(message.method, message.params ?? {}, message.sessionId)
  }
}

// A website cannot write to the operator's Downloads via navigation, a
// popup or an automatic click. File saves go through the host's file policy.
export async function isolatedBrowserContext(cdp: Cdp) {
  const { browserContextId } = await cdp.send<{ browserContextId: string }>(
    'Target.createBrowserContext',
    { disposeOnDetach: true },
  )

  try {
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId })
    return browserContextId
  } catch (error) {
    await cdp.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
    throw error
  }
}

function installed(file: string): boolean {
  try {
    return isAbsolute(file) && statSync(file).isFile() && isExecutable(file)
  } catch {
    return false
  }
}

/** Discover the standalone browser. WebView2 and WebKit are not browser installations. */
export function findBrowser(env = process.env): string | undefined {
  const windows = process.platform === 'win32'
  const dirs = (envValue(env, 'PATH') ?? '').split(delimiter).filter(isAbsolute)
  const options: string[] = []
  if (windows) {
    for (const key of ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA']) {
      const root = envValue(env, key)
      if (!root || !isAbsolute(root)) continue
      options.push(
        join(root, 'Microsoft/Edge/Application/msedge.exe'),
        join(root, 'Google/Chrome/Application/chrome.exe'),
      )
    }
  } else if (process.platform === 'darwin') options.push(...MAC_BROWSERS)
  else options.push('/opt/google/chrome/chrome', '/opt/microsoft/msedge/msedge')

  for (const name of windows ? ['msedge.exe', 'chrome.exe', 'chromium.exe'] : NAMES)
    for (const dir of dirs) options.push(join(dir, name))
  if (process.platform === 'linux') options.push('/snap/bin/chromium')

  return options.find(installed)
}

// A confined Ubuntu package cannot use hidden directories under the normal home.
// Preserve separate profiles for the account, server and task browser.
function isolatedProfile(executable: string, profile: string): string {
  if (
    process.platform !== 'linux' ||
    (!executable.startsWith('/snap/bin/') &&
      !(executable === '/usr/bin/chromium-browser' && installed('/snap/bin/chromium')))
  )
    return profile
  const base = join(homedir(), 'snap/chromium/common/ngertiin')
  const name = createHash('sha256').update(profile).digest('hex')
  const folder = join(base, name)
  for (const dir of [base, folder]) {
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const info = lstatSync(dir)
    if (
      !info.isDirectory() ||
      info.uid !== process.getuid?.() ||
      info.mode & 0o077 ||
      realpathSync(dir) !== dir
    )
      throw new Error('Chromium needs a private account profile in its Snap data folder.')
  }
  return folder
}

/** A headless Chromium on its own profile; it quits when the host does, as its pipe closes. */
export function launchChromium(executable: string, profile: string): Browser {
  const args = [
    '--headless=new',
    '--remote-debugging-pipe',
    `--user-data-dir=${isolatedProfile(executable, profile)}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--hide-scrollbars',
    '--mute-audio',
    '--disable-background-networking',
    '--disable-sync',
    '--disable-extensions',
    '--disable-component-update',
    // Chromium clones its own app bundle at start, which macOS reports as Ngertiin modifying apps.
    '--disable-features=MacAppCodeSignClone',
  ]

  // Chromium will not start as root with its sandbox, as `ngertiin agent` may run on a server.
  if (process.getuid?.() === 0) args.push('--no-sandbox')
  const child = spawn(executable, args, {
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'],
  })
  const write = child.stdio[3] as Writable
  const read = child.stdio[4] as Readable

  // A browser that dies resets its pipes: its exit ends the connection (cli-browser.ts), and an
  // unheard error here would take `ngertiin agent` down with it.
  write.on('error', () => {})
  read.on('error', () => {})

  return {
    write,
    read,
    exited: new Promise((resolve) => {
      child.once('exit', () => resolve())
      child.once('error', () => resolve())
    }),
  }
}

/** A page's side of the shared HAR recorder (browser-recording.ts), over its debugging session. */
export function recorder(cdp: Cdp, sessionId: string): RecordedTab['debugger'] {
  type OnMessage = Parameters<RecordedTab['debugger']['on']>[1]
  const forwards = new Map<OnMessage, Listener>()

  return {
    attach: () => {},
    // The page still follows its requests after a recording, without their bodies.
    detach: () => void cdp.send('Network.enable', NO_BODIES, sessionId).catch(() => {}),
    isAttached: () => true,
    sendCommand: (method, params) => cdp.send(method, params, sessionId),
    on: (_event, listener) => {
      const forward: Listener = (method, params, from) => {
        if (from === sessionId) listener({}, method, params)
      }

      forwards.set(listener, forward)
      cdp.listeners.add(forward)
    },
    off: (_event, listener) => {
      cdp.listeners.delete(forwards.get(listener)!)
      forwards.delete(listener)
    },
  }
}
