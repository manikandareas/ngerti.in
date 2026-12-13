import { Cdp } from './cli-chromium.ts'
import { failed } from './cua-host.ts'
import { ProjectPage } from './project-page.ts'
import type { Browser } from './cli-chromium.ts'
import type { BrowserCall } from './browser-stream.ts'
import type { CuaToolResult } from './cua-host.ts'
import type { SocketEvent, SocketLike } from './tunnel-streams.ts'
import type {
  ProjectBrowserInit,
  BrowserOutput,
  BrowserInput,
} from '../../../src/api/project-browser.ts'

type Profile = { key: string; cdp: Cdp; context: Promise<string>; users: number }
type Entry = { profile: Profile; page?: ProjectPage; timer?: ReturnType<typeof setTimeout> }
type Write = (output: BrowserOutput) => void
type Viewer = { send: (input: BrowserInput) => void; close: (detach: boolean) => void }
type Call = (call: BrowserCall) => Promise<CuaToolResult>

/** A profile belongs to one server-authorized checkout and Task. Never use the operator's browser profile. */
export class ProjectBrowserPool {
  private launch: () => Browser
  private cdp?: Cdp
  private profiles = new Map<string, Profile>()
  private pages = new Map<string, Entry>()
  private viewers = new Set<() => void>()
  private next = 1_000_000_000
  private stop?: ReturnType<typeof setTimeout>
  constructor(launch: () => Browser) {
    this.launch = launch
  }
  connect() {
    return new ProjectBrowserStream(this)
  }
  private browser() {
    clearTimeout(this.stop)
    if (this.cdp) return this.cdp
    const browser = this.launch()
    const cdp = new Cdp(browser)

    this.cdp = cdp
    void browser.exited.then(() => {
      cdp.end()
      if (cdp !== this.cdp) return
      this.cdp = undefined
      for (const end of [...this.viewers]) end()
      for (const [key, entry] of this.pages) this.drop(key, entry)
    })

    return cdp
  }
  private profile(key: string) {
    const existing = this.profiles.get(key)

    if (existing) return existing
    const cdp = this.browser()
    const context = cdp
      .send<{ browserContextId: string }>('Target.createBrowserContext', { disposeOnDetach: true })
      .then(async ({ browserContextId }) => {
        await cdp.send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId })

        return browserContextId
      })
    const profile = { key, cdp, context, users: 0 }

    this.profiles.set(key, profile)

    return profile
  }
  private drop(key: string, entry: Entry) {
    if (this.pages.get(key) !== entry) return
    this.pages.delete(key)
    clearTimeout(entry.timer)
    entry.page?.destroy()
    const profile = entry.profile

    if (--profile.users > 0) return
    this.profiles.delete(profile.key)
    void profile.context
      .then((browserContextId) =>
        profile.cdp.send('Target.disposeBrowserContext', { browserContextId }),
      )
      .catch(() => {})
    if (!this.pages.size && this.cdp) {
      this.stop = setTimeout(() => {
        if (!this.pages.size && this.cdp === profile.cdp) {
          this.cdp = undefined
          void profile.cdp.send('Browser.close').catch(() => {})
        }
      }, 8000)
      this.stop.unref?.()
    }
  }
  async attach(init: ProjectBrowserInit, write: Write, end: () => void): Promise<Viewer> {
    const key = JSON.stringify([init.scope, init.tab, init.profile])
    let entry = this.pages.get(key)

    if (entry && (entry.page?.active || !entry.page))
      throw new Error('The preview is already open.')
    const restored = !!entry

    if (!entry) {
      if (this.pages.size >= 12) throw new Error('Close another browser preview first.')
      const profile = this.profile(init.profile === 'private' ? key : init.scope)
      const { cdp } = profile

      profile.users++
      entry = { profile }
      this.pages.set(key, entry)
      try {
        const browserContextId = await profile.context
        const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', {
          url: 'about:blank',
          browserContextId,
        })
        const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', {
          targetId,
          flatten: true,
        })

        if (this.pages.get(key) !== entry) throw new Error('Preview closed.')
        entry.page = new ProjectPage(init, ++this.next, cdp, targetId, sessionId)
        await entry.page.start()
      } catch (error) {
        this.drop(key, entry)
        throw error
      }
    }
    clearTimeout(entry.timer)
    const page = entry.page!
    const token = page.attach(write, restored)

    this.viewers.add(end)

    return {
      send: (input) => page.dispatch(input, token),
      close: (detach) => {
        if (!this.viewers.delete(end)) return
        page.detach()
        if (detach) {
          entry.timer = setTimeout(() => this.drop(key, entry), 45_000)
          entry.timer.unref?.()
        } else this.drop(key, entry)
      },
    }
  }
  /** An agent sees only a visible tab handed to this exact Task. Never proxy evaluation, form fills or HARs. */
  async call(input: BrowserCall, other: Call): Promise<CuaToolResult> {
    const mine = [...this.pages.values()].flatMap((row) =>
      row.page?.shared &&
      row.page.init.team === input.team &&
      row.page.init.session === input.session
        ? [row.page]
        : [],
    )

    if (input.action === 'tabs' && mine.length) {
      const result = await other(input)

      if (result.isError) return result
      const existing = JSON.parse((result.content[0] as { text: string }).text) as unknown[]
      const extra = mine.map((page) => ({
        tab: page.id,
        url: page.delegatedOrigin,
        sharedPreview: true,
        actions: ['screenshot', 'click', 'navigate'],
      }))

      return { content: [{ type: 'text', text: JSON.stringify([...existing, ...extra]) }] }
    }
    if (input.tab === undefined || input.tab < 1_000_000_000) return other(input)
    const page = mine.find((page) => page.id === input.tab)

    if (!page) return failed('This preview is private, closed or controlled by the user.')
    try {
      const shot = await page.agentAction(input.action, input.url, input.point)

      return {
        content: shot
          ? [{ type: 'image', mimeType: 'image/jpeg', data: shot }]
          : [{ type: 'text', text: 'Preview updated.' }],
      }
    } catch {
      return failed(
        'Preview action refused. Check control and use screenshots, clicks or same-origin navigation only.',
      )
    }
  }
}

class ProjectBrowserStream implements SocketLike {
  readyState = 0
  private events = new Map<string, Set<(event: SocketEvent) => void>>()
  private opening = false
  private viewer?: Viewer
  private pool: ProjectBrowserPool
  private idle?: ReturnType<typeof setTimeout>
  constructor(pool: ProjectBrowserPool) {
    this.pool = pool
    queueMicrotask(() => {
      if (!this.readyState) {
        this.readyState = 1
        this.ping()
        this.emit('open', {})
      }
    })
  }
  private ping() {
    clearTimeout(this.idle)
    this.idle = setTimeout(() => this.close(), 30000)
    this.idle.unref?.()
  }
  private emit(type: string, event: SocketEvent) {
    for (const fn of this.events.get(type) ?? []) fn(event)
  }
  addEventListener(type: string, fn: (event: SocketEvent) => void) {
    const listeners = this.events.get(type) ?? new Set()

    listeners.add(fn)
    this.events.set(type, listeners)
  }
  send(raw: string) {
    if (this.readyState !== 1) return
    try {
      const input = JSON.parse(raw) as ProjectBrowserInit | BrowserInput

      this.ping()
      if (input.type === 'open') {
        if (this.opening || !input.session || !input.team || !input.scope || !input.tab)
          throw new Error('Invalid preview scope.')
        this.opening = true
        const write: Write = (output) => {
          if (this.readyState === 1) this.emit('message', { data: JSON.stringify(output) })
        }

        void this.pool
          .attach(input, write, () => this.close())
          .then(
            (viewer) => {
              if (this.readyState === 1) this.viewer = viewer
              else viewer.close(false)
            },
            () => {
              write({
                type: 'error',
                message: 'Cannot open this preview. Check Chromium or close the other viewer.',
              })
              this.close()
            },
          )

        return
      }
      if (input.type === 'detach' || input.type === 'end') {
        this.viewer?.close(input.type === 'detach')
        this.viewer = undefined
        this.close()

        return
      }
      this.viewer?.send(input)
    } catch {
      this.close()
    }
  }
  close() {
    if (this.readyState === 3) return
    this.readyState = 3
    clearTimeout(this.idle)
    this.viewer?.close(false)
    this.emit('close', { code: 1000 })
    this.events.clear()
  }
}
