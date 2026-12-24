import { Cdp } from './cli-chromium.ts'
import { failed } from './cua-host.ts'
import { ProjectPage } from './project-page.ts'
import type { Browser } from './cli-chromium.ts'
import type { BrowserCall } from './browser-stream.ts'
import type { CuaToolResult } from './cua-host.ts'
import { ProjectBrowserStream } from './project-browser-stream.ts'
import type {
  ProjectBrowserInit,
  BrowserOutput,
  BrowserInput,
} from '../../../src/api/project-browser.ts'

type Profile = { key: string; cdp: Cdp; context: Promise<string>; users: number }
type Entry = { profile: Profile; page?: ProjectPage; timer?: ReturnType<typeof setTimeout> }
export type Write = (output: BrowserOutput) => void
type Watcher = { write: Write; end: () => void }
export type Viewer = { send: (input: BrowserInput) => void; close: (detach: boolean) => void }
type Call = (call: BrowserCall) => Promise<CuaToolResult>

/** A profile belongs to one server-authorized checkout and Task. Never use the operator's browser profile. */
export class ProjectBrowserPool {
  private launch: () => Browser
  private cdp?: Cdp
  private profiles = new Map<string, Profile>()
  private pages = new Map<string, Entry>()
  private viewers = new Set<() => void>()
  private agents = new Map<string, { page: ProjectPage; watchers: Set<Watcher> }>()
  agentViews(team: string, session: string) {
    return [...this.agents.values()].flatMap(({ page }) =>
      page.init.team === team && page.init.session === session
        ? [{ tab: page.id, view: page.init.scope }]
        : [],
    )
  }
  registerAgent(page: ProjectPage) {
    this.agents.set(page.init.scope, { page, watchers: new Set() })
  }
  forgetAgent(page: ProjectPage) {
    const view = this.agents.get(page.init.scope)

    this.agents.delete(page.init.scope)
    for (const { end } of [...(view?.watchers ?? [])]) end()
    page.destroy()
  }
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
    if (init.scope.startsWith('agent:')) {
      const entry = this.agents.get(init.scope)
      const page = entry?.page

      if (
        !entry ||
        !page ||
        page.init.team !== init.team ||
        page.init.session !== init.session ||
        page.init.tab !== init.tab
      )
        throw new Error('Tab unavailable.')
      // The owner may watch from several windows or devices; they share one capture.
      const watcher = { write, end }
      const { watchers } = entry
      const broadcast: Write = (output) => {
        for (const other of [...watchers]) other.write(output)
      }

      watchers.add(watcher)
      let token: number

      if (page.active) {
        token = page.join()
        write({ type: 'ready', restored: true })
      } else token = page.attach(broadcast, true)

      return {
        send: (input) => page.dispatch(input, token),
        close: () => {
          if (watchers.delete(watcher) && !watchers.size) page.detach()
        },
      }
    }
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
