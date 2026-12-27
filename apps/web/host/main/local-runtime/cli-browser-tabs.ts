import { Cdp, isolatedBrowserContext, recorder } from './cli-chromium.ts'
import type { Browser, Listener } from './cli-chromium.ts'
import type { CuaToolResult } from './cua-host.ts'
import type { ProjectPage } from './project-page.ts'
import type { ProjectBrowserPool } from './project-browser.ts'
import type { RecordedTab } from './browser-recording.ts'
type Tab = RecordedTab & {
  conversation: string
  page?: ProjectPage
  targetId: string
  sessionId: string
  loading: boolean
  stopped: Set<() => void>
}

export const LOAD_TIMEOUT_MS = 20_000
const VIEWPORT = { width: 1440, height: 900 }

export const text = (value: unknown): CuaToolResult => ({
  content: [
    {
      type: 'text',
      text: typeof value === 'string' ? value : JSON.stringify(value ?? null),
    },
  ],
})

export function createBrowserTabs(
  launch: () => Browser,
  pool?: ProjectBrowserPool,
  retained = () => false,
) {
  let connection: Cdp | undefined
  const tabs = new Map<number, Tab>()
  // Each conversation's tabs share a browser context of their own, so a sign-in or cookie in
  // one conversation never reaches another on a shared computer; it goes with its last tab.
  const contexts = new Map<string, Promise<string>>()
  /** Each conversation's opens still in flight, whose tabs are not in `tabs` yet. */
  const opening = new Map<string, number>()
  let lastTab = 0
  const held = (conversation: string) =>
    [...tabs.values()].filter((t) => t.conversation === conversation).length +
    (opening.get(conversation) ?? 0)

  let idle: ReturnType<typeof setTimeout> | undefined
  let exited: Promise<void> | undefined
  let closing: Promise<void> | undefined
  const releaseIdle = () => {
    clearTimeout(idle)
    if (!connection || tabs.size || opening.size || retained()) return
    idle = setTimeout(() => {
      if (!connection || tabs.size || opening.size || retained() || closing) return
      const owner = connection

      closing = exited
      void owner.send('Browser.close').catch(() => {
        if (connection === owner) closing = undefined
      })
    }, 1500)
    idle.unref()
  }
  const releaseContext = (key: string) => {
    if (held(key) > 0) return
    const context = contexts.get(key)
    const cdp = connection

    contexts.delete(key)
    void context
      ?.then((browserContextId) => cdp?.send('Target.disposeBrowserContext', { browserContextId }))
      .catch(() => {})
  }
  const forget = (tab: Tab) => {
    if (!tabs.delete(tab.id)) return
    if (tab.page) pool?.forgetAgent(tab.page)
    for (const resolve of tab.stopped) resolve()
    tab.stopped.clear()
    releaseContext(tab.conversation)
    releaseIdle()
  }

  const onEvent: Listener = (method, params, sessionId) => {
    if (
      method !== 'Page.frameStartedLoading' &&
      method !== 'Page.frameStoppedLoading' &&
      method !== 'Target.detachedFromTarget'
    )
      return
    const tab = [...tabs.values()].find((t) => t.sessionId === (params.sessionId ?? sessionId))

    if (!tab) return
    if (method === 'Target.detachedFromTarget') forget(tab)
    if (params.frameId !== tab.targetId) return
    if (method === 'Page.frameStartedLoading') tab.loading = true
    if (method === 'Page.frameStoppedLoading') {
      tab.loading = false
      for (const resolve of tab.stopped) resolve()
      tab.stopped.clear()
    }
  }
  const connect = (): Cdp => {
    if (connection) return connection
    const browser = launch()
    const cdp = new Cdp(browser)

    exited = browser.exited
    cdp.listeners.add(onEvent)
    void browser.exited.then(() => {
      cdp.end()
      if (connection !== cdp) return
      connection = undefined
      closing = undefined
      contexts.clear()
      for (const tab of tabs.values()) forget(tab)
    })
    connection = cdp

    return cdp
  }
  /** Resolves once the page stops loading, or after the timeout either way. */
  const loaded = (tab: Tab) =>
    tab.loading
      ? new Promise<void>((resolve) => {
          tab.stopped.add(resolve)
          setTimeout(resolve, LOAD_TIMEOUT_MS)
        })
      : Promise.resolve()
  const go = async (cdp: Cdp, tab: Tab, url: string) => {
    tab.loading = true
    const { errorText } = await cdp.send<{ errorText?: string }>(
      'Page.navigate',
      { url },
      tab.sessionId,
    )

    // A failed load leaves the tab on its error page, which `describe` reports.
    if (errorText) tab.loading = false
    await loaded(tab)
  }
  const describe = async (cdp: Cdp, tab: Tab) => {
    const { targetInfo } = await cdp.send<{ targetInfo: { url: string; title: string } }>(
      'Target.getTargetInfo',
      { targetId: tab.targetId },
    )

    return { tab: tab.id, url: targetInfo.url, title: targetInfo.title, loading: tab.loading }
  }
  /** The tab, then its page as a snapshot, so opening a page needs no second call to read it. */
  const seen = async (cdp: Cdp, tab: Tab): Promise<CuaToolResult> => {
    const { content } = text(await describe(cdp, tab))
    const page = await tab.page
      ?.drive({
        action: 'snapshot',
        team: tab.page.init.team,
        session: tab.page.init.session,
        tab: tab.id,
      })
      // The first line repeats the address and title above.
      .then(
        (shown) => ({ text: shown.text.slice(shown.text.indexOf('\n') + 1) }),
        (error: unknown) => ({ text: error instanceof Error ? error.message : String(error) }),
      )

    return { content: page ? [...content, { type: 'text', text: page.text }] : content }
  }

  const open = async (
    cdp: Cdp,
    conversation: string,
    url: string,
    prepare?: (tab: Tab) => Promise<void>,
  ) => {
    opening.set(conversation, (opening.get(conversation) ?? 0) + 1)
    try {
      const tab = await openTab(cdp, conversation)

      try {
        await prepare?.(tab)
        await go(cdp, tab, url)

        return tab
      } catch (error) {
        await cdp.send('Target.closeTarget', { targetId: tab.targetId }).catch(() => {})
        forget(tab)
        throw error
      }
    } finally {
      const left = (opening.get(conversation) ?? 1) - 1

      if (left > 0) opening.set(conversation, left)
      else opening.delete(conversation)
      releaseContext(conversation)
      releaseIdle()
    }
  }
  const openTab = async (cdp: Cdp, conversation: string) => {
    const context =
      contexts.get(conversation) ??
      isolatedBrowserContext(cdp).catch((error: unknown) => {
        // Do not discard a new context created after a browser restart.
        if (contexts.get(conversation) === context) contexts.delete(conversation)
        throw error
      })

    contexts.set(conversation, context)
    const { targetId } = await cdp.send<{ targetId: string }>('Target.createTarget', {
      url: 'about:blank',
      browserContextId: await context,
    })
    let opened: Tab | undefined
    try {
      const { sessionId } = await cdp.send<{ sessionId: string }>('Target.attachToTarget', {
        targetId,
        flatten: true,
      })
      const tab: Tab = {
        id: ++lastTab,
        conversation,
        targetId,
        sessionId,
        loading: false,
        stopped: new Set(),
        debugger: recorder(cdp, sessionId),
      }

      opened = tab
      tabs.set(tab.id, tab)
      await cdp.send('Page.enable', {}, sessionId)
      // Chromium holds back input on every tab but the newest unless each one counts as focused.
      await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId)
      await cdp.send(
        'Emulation.setDeviceMetricsOverride',
        { ...VIEWPORT, deviceScaleFactor: 1, mobile: false },
        sessionId,
      )

      return tab
    } catch (error) {
      if (opened) forget(opened)
      await cdp.send('Target.closeTarget', { targetId }).catch(() => {})
      throw error
    }
  }

  return {
    tabs,
    connect,
    held,
    open,
    describe,
    seen,
    loaded,
    go,
    forget,
    releaseIdle,
    closingBrowser: () => closing,
  }
}
