// `local_browser` under `ngertiin agent`, with no Desktop: each tab is a page of a headless
// Chromium on the computer, driven over its debugging pipe, so no debugging port is opened.

import { ProjectPage } from './project-page.ts'
import { join } from 'node:path'
import { ProjectBrowserPool } from './project-browser.ts'
import { startRecording, stopRecording } from './browser-recording.ts'
import { LocalBrowserStream } from './browser-stream.ts'
import { launchChromium } from './cli-chromium.ts'
import { failed } from './cua-host.ts'
import { createBrowserTabs, LOAD_TIMEOUT_MS } from './cli-browser-tabs.ts'
import type { BrowserCall } from './browser-stream.ts'
import type { Browser } from './cli-chromium.ts'
import type { CuaToolResult } from './cua-host.ts'

const CALL_TIMEOUT_MS = 30_000

/** Each tab is a whole page kept in memory, so a conversation keeps a bounded number open. */
const MAX_TABS = 10
/** The actions on one of the conversation's tabs; the rest need a Desktop's screen and dock. */
const TAB_ACTIONS = new Set([
  'navigate',
  'eval',
  'screenshot',
  'close',
  'record_start',
  'record_stop',
])
const NO_SCREEN =
  'This computer runs Ngertiin without a screen, so its tabs cannot be shown; take a screenshot instead.'

const isHttp = (url: string | undefined): url is string =>
  url !== undefined && /^https?:\/\//i.test(url)

const text = (value: unknown): CuaToolResult => ({
  content: [
    {
      type: 'text',
      text: typeof value === 'string' ? value : JSON.stringify(value ?? null, null, 2),
    },
  ],
})

/** Fails `work` once `ms` pass, as a page that never answers would otherwise hang the call. */
function within<T>(work: Promise<T>, ms = CALL_TIMEOUT_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`The call did not finish within ${String(ms / 1000)}s.`)),
      ms,
    )

    work.finally(() => clearTimeout(timer)).then(resolve, reject)
  })
}

/** Runs `local_browser` calls on one browser, started on the first and again after it exits. */
export function createCliBrowser(launch: () => Browser, harDir: string, pool?: ProjectBrowserPool) {
  const { tabs, connect, held, open, describe, loaded, go, forget } = createBrowserTabs(
    launch,
    pool,
  )

  return async function run(call: BrowserCall): Promise<CuaToolResult> {
    if (!call.session) return failed('session is required.')
    const mine = [...tabs.values()].filter(
      (t) => t.conversation === call.session && (!t.page || t.page.init.team === call.team),
    )

    if (call.action === 'tabs')
      return text(await Promise.all(mine.map((t) => describe(connect(), t))))
    if (call.action === 'open') {
      if (!isHttp(call.url)) return failed('url must be an http(s) URL.')
      if (held(call.session) >= MAX_TABS)
        return failed(
          `This conversation already has ${String(MAX_TABS)} tabs open; close one with action "close" first.`,
        )
      const cdp = connect()

      const tab = await open(cdp, call.session, call.url)

      if (pool) {
        const page = new ProjectPage(
          {
            type: 'open',
            team: call.team,
            session: call.session,
            scope: 'agent:' + crypto.randomUUID(),
            tab: String(tab.id),
            profile: 'task',
          },
          tab.id,
          cdp,
          tab.targetId,
          tab.sessionId,
        )

        await page.start()
        tab.page = page
        pool.registerAgent(page)
      }

      return text(await describe(cdp, tab))
    }

    const cdp = connect()
    const tab = mine.find((t) => t.id === call.tab)

    if (!tab)
      return failed(
        `Tab ${String(call.tab)} is not one this conversation opened; list its tabs with action "tabs".`,
      )
    if (tab.page && call.action === 'show') return text(await describe(cdp, tab))
    if (tab.page?.userControlled) return failed('User control is active. Wait for hand back.')
    if (call.action === 'eval' && call.privateFill) tab.page?.protectDocument()
    if (!['snapshot', 'wait', 'screenshot'].includes(call.action)) tab.page?.signalActivity()
    if (!TAB_ACTIONS.has(call.action)) {
      if (
        tab.page &&
        [
          'move',
          'hover',
          'click',
          'double_click',
          'drag',
          'scroll',
          'press',
          'type',
          'select',
          'wait',
          'snapshot',
          'back',
          'forward',
          'reload',
        ].includes(call.action)
      )
        return text(await tab.page.drive(call))

      return failed(NO_SCREEN)
    }
    if (call.action === 'navigate') {
      if (!isHttp(call.url)) return failed('url must be an http(s) URL.')
      await within(go(cdp, tab, call.url), LOAD_TIMEOUT_MS).catch(() => {})

      return text(await describe(cdp, tab))
    }
    if (call.action === 'eval') {
      if (!call.script) return failed('script is required.')
      const { result, exceptionDetails } = await within(
        cdp.send<{
          result: { value?: unknown }
          exceptionDetails?: { text: string; exception?: { description?: string } }
        }>(
          'Runtime.evaluate',
          { expression: call.script, awaitPromise: true, returnByValue: true, userGesture: true },
          tab.sessionId,
        ),
      )

      if (exceptionDetails)
        throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      await loaded(tab)

      return text(result.value === undefined ? 'undefined' : result.value)
    }
    if (call.action === 'close') {
      await cdp.send('Target.closeTarget', { targetId: tab.targetId })
      forget(tab)

      return text(`Closed tab ${String(tab.id)}.`)
    }
    if (call.action === 'record_start') {
      await startRecording(tab)

      return text(`Recording tab ${String(tab.id)}. Use the page, then call record_stop.`)
    }
    if (call.action === 'record_stop')
      return text(
        await stopRecording(tab, {
          dir: harDir,
          creator: { name: 'Ngertiin CLI', version: process.env.NGERTIIN_CLI_VERSION ?? 'dev' },
        }),
      )
    const { data } = await within(
      cdp.send<{ data: string }>(
        'Page.captureScreenshot',
        { format: 'jpeg', quality: 80 },
        tab.sessionId,
      ),
    )

    return {
      content: [
        { type: 'image', mimeType: 'image/jpeg', data },
        { type: 'text', text: JSON.stringify(await describe(cdp, tab)) },
      ],
    }
  }
}

/** The CLI host's `local_browser`, offered only when the computer has a Chromium to run it on. */
export function cliBrowser(dataDir: string, executable: string | undefined) {
  if (!executable) return {}
  const profile = join(dataDir, 'project-browser')
  const previews = new ProjectBrowserPool(() => launchChromium(executable, profile))
  const run = createCliBrowser(
    () => launchChromium(executable, join(dataDir, 'browser')),
    join(dataDir, 'har'),
    previews,
  )

  return {
    connectBrowser: () =>
      new LocalBrowserStream(async (input) => {
        const result = await previews.call(input, run)

        return { ...result, browserViews: previews.agentViews(input.team, input.session) }
      }),
    connectProjectBrowser: () => previews.connect(),
  }
}
