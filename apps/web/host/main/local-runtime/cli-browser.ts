// `local_browser` under `ngertiin agent`, with no Desktop: each tab is a page of a headless
// Chromium on the computer, driven over its debugging pipe, so no debugging port is opened.

import { startReplay } from './browser-replay.ts'
import { ProjectPage } from './project-page.ts'
import { join } from 'node:path'
import { ProjectBrowserPool } from './project-browser.ts'
import { startRecording, stopRecording } from './browser-recording.ts'
import { LocalBrowserStream } from './browser-stream.ts'
import { launchChromium } from './cli-chromium.ts'
import { failed } from './cua-host.ts'
import { createBrowserTabs, LOAD_TIMEOUT_MS, text } from './cli-browser-tabs.ts'
import type { TunnelClientDeps } from './tunnel-streams.ts'
import type { FilePolicy } from './bridge-files.ts'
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
const PAGE_ACTIONS = new Set(
  'act read move hover click double_click drag scroll press type select wait snapshot back forward reload'.split(
    ' ',
  ),
)
const NO_SCREEN =
  'This computer runs Ngertiin without a screen, so its tabs cannot be shown; take a screenshot instead.'

const isHttp = (url: string | undefined): url is string =>
  url !== undefined && /^https?:\/\//i.test(url)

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
export function createCliBrowser(
  launch: () => Browser,
  harDir: string,
  pool?: ProjectBrowserPool,
  downloads?: FilePolicy,
) {
  const recordings = new Map<string, Awaited<ReturnType<typeof startReplay>>>()
  const starting = new Set<string>()
  const {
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
    closingBrowser,
  } = createBrowserTabs(launch, pool, () => recordings.size > 0 || starting.size > 0)
  const expiry = new Map<string, ReturnType<typeof setTimeout>>()

  function discard(key: string) {
    clearTimeout(expiry.get(key))
    expiry.delete(key)
    recordings.get(key)?.close()
    recordings.delete(key)
    releaseIdle()
  }

  return async function run(
    call: BrowserCall,
    signal?: AbortSignal,
  ): Promise<CuaToolResult & { replayStarted?: true }> {
    if (!call.session) return failed('session is required.')
    if ((call.replay || call.action === 'replay_start') && (!pool || !call.replayRun))
      return failed('Browser Replay requires a preview-enabled runtime and an active run.')
    const key = JSON.stringify([call.team, call.session])
    const existing = recordings.get(key)

    if (existing && existing.run !== call.replayRun && call.replayRun) {
      discard(key)
    }
    const replay = recordings.get(key)
    const begin = async (page: ProjectPage) => {
      if (!call.replayRun || starting.has(key) || recordings.size + starting.size >= 3 || replay)
        throw new Error('Cannot start another replay.')
      starting.add(key)
      try {
        const recording = await startReplay(connect(), page, call.replayRun)

        recordings.set(key, recording)
        expiry.set(key, setTimeout(() => discard(key), 15 * 60_000).unref())
      } finally {
        starting.delete(key)
      }
    }

    if (call.action === 'replay_upload') {
      if (!replay || replay.run !== call.replayRun || !call.url)
        return failed('Replay unavailable.')
      await replay.upload(call.url)
      if (recordings.get(key) === replay) discard(key)

      return text('Uploaded')
    }
    const mine = [...tabs.values()].filter((t) => t.conversation === key)

    if (call.action === 'tabs')
      return text(await Promise.all(mine.map((t) => describe(connect(), t))))
    if (call.action === 'open') {
      if (!isHttp(call.url)) return failed('url must be an http(s) URL.')
      if (held(key) >= MAX_TABS)
        return failed(
          `This conversation already has ${String(MAX_TABS)} tabs open; close one with action "close" first.`,
        )
      const closing = closingBrowser()

      if (closing) await within(closing, 5000)
      const cdp = connect()

      let started: Awaited<ReturnType<typeof startReplay>> | undefined
      const tab = await open(cdp, key, call.url, async (tab) => {
        if (!pool) return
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
        await page.watch()
        tab.page = page
        pool.registerAgent(page)
        if (call.replay) {
          await begin(page)
          started = recordings.get(key)
        } else if (replay?.run === call.replayRun) replay?.focus(page)
      }).catch((error: unknown) => {
        if (started && recordings.get(key) === started) {
          discard(key)
        }
        throw error
      })

      const opened = await seen(cdp, tab)

      return call.replay ? { ...opened, replayStarted: true } : opened
    }

    const tab = mine.find((t) => t.id === call.tab)

    if (!tab)
      return failed(
        `Tab ${String(call.tab)} is not one this conversation opened; list its tabs with action "tabs".`,
      )
    const cdp = connect()

    if (tab.page && call.action === 'show' && tab.page.userControlled)
      return text(await describe(cdp, tab))
    if (tab.page?.userControlled && call.action !== 'replay_stop')
      return failed('User control is active. Wait for hand back.')
    if (
      call.action === 'replay_stop' ||
      (call.action === 'close' && replay?.active === tab.page && replay)
    ) {
      if (!replay || replay.run !== call.replayRun) return failed('No recording for this run.')
      const size = await replay.finish()

      if (call.action === 'close') {
        await cdp.send('Target.closeTarget', { targetId: tab.targetId })
        forget(tab)
      }
      if (!size) return failed('No public frames to save.')

      return {
        ...text('Replay ready'),
        replayFile: { size, mime: replay.mime, truncated: replay.truncated },
      } as CuaToolResult
    }
    if (call.action === 'replay_start') {
      if (!tab.page) return failed('Browser Replay is unavailable for this tab.')
      await begin(tab.page)

      return { ...text('Recording started. Finish with replay_stop.'), replayStarted: true }
    }
    if (tab.page && replay && replay.run === call.replayRun && call.action !== 'close')
      replay.focus(tab.page)
    if (tab.page && call.action === 'show') return text(await describe(cdp, tab))
    if (call.action === 'eval' && call.privateFill) tab.page?.protectDocument()
    if (!['snapshot', 'read', 'wait', 'screenshot'].includes(call.action))
      tab.page?.signalActivity()
    if (call.action === 'download') {
      if (!downloads || !tab.page || !signal)
        return failed('Browser downloads are unavailable. Check file transfer settings.')
      try {
        return text(await tab.page.download(call.selector ?? '', downloads, signal))
      } catch {
        return failed(
          'Could not save this link. Use one visible, public file on this site with a known size up to 100 MiB.',
        )
      }
    }
    if (!TAB_ACTIONS.has(call.action)) {
      if (tab.page && PAGE_ACTIONS.has(call.action)) {
        const result = await tab.page.drive(call)

        return { ...text(result.text), ...(result.failed ? { isError: true } : {}) }
      }

      return failed(NO_SCREEN)
    }
    if (call.action === 'navigate') {
      if (!isHttp(call.url)) return failed('url must be an http(s) URL.')
      await within(go(cdp, tab, call.url), LOAD_TIMEOUT_MS).catch(() => {})

      return seen(cdp, tab)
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
    const clip = call.selector ? await tab.page?.region(call.selector) : undefined
    const { data } = await within(
      cdp.send<{ data: string }>(
        'Page.captureScreenshot',
        { format: 'jpeg', quality: 80, clip },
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
export function cliBrowser(
  dataDir: string,
  executable: string | undefined,
  downloads?: FilePolicy,
): Pick<TunnelClientDeps, 'browserDownload' | 'connectBrowser' | 'connectProjectBrowser'> {
  if (!executable) return {}
  const profile = join(dataDir, 'project-browser')
  const previews = new ProjectBrowserPool(() => launchChromium(executable, profile))
  const run = createCliBrowser(
    () => launchChromium(executable, join(dataDir, 'browser')),
    join(dataDir, 'har'),
    previews,
    downloads,
  )

  return {
    ...(downloads ? { browserDownload: true as const } : {}),
    connectBrowser: () =>
      new LocalBrowserStream(async (input, signal) => {
        const result = await previews.call(input, (call) => run(call, signal))

        return { ...result, browserViews: previews.agentViews(input.team, input.session) }
      }),
    connectProjectBrowser: () => previews.connect(),
  }
}
