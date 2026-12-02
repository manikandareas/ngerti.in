import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { totalmem, cpus, platform, release } from 'node:os'
import { chromium, webkit } from 'playwright'
import { createHash } from 'node:crypto'

const directory = fileURLToPath(new URL('.', import.meta.url))
const params = JSON.parse(await readFile(resolve(directory, 'parameters.json'), 'utf8'))
const label = process.argv[2]
assert.match(
  label ?? '',
  /^[a-zA-Z0-9_-]+$/,
  'Usage: node benchmark/run.mjs <label> [chromium|webkit|both]',
)
const engines =
  process.argv[3] === 'chromium'
    ? { chromium }
    : process.argv[3] === 'webkit'
      ? { webkit }
      : { chromium, webkit }
const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
}
const dist = process.env.BENCHMARK_DIST
  ? resolve(process.env.BENCHMARK_DIST)
  : resolve(directory, '.dist')
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname
  const file = resolve(dist, '.' + (pathname === '/' ? '/index.html' : pathname))
  if (!file.startsWith(dist + '/')) {
    res.writeHead(403).end()
    return
  }
  try {
    res.setHeader('Content-Type', MIME[extname(file)] ?? 'application/octet-stream')
    res.end(await readFile(file))
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const origin = 'http://127.0.0.1:' + server.address().port
function stats(samples) {
  const ordered = samples.slice().sort((a, b) => a - b)
  return {
    count: samples.length,
    p50: +ordered[Math.ceil(samples.length * 0.5) - 1].toFixed(1),
    p95: +ordered[Math.ceil(samples.length * 0.95) - 1].toFixed(1),
    max: +ordered.at(-1).toFixed(1),
  }
}
const windowParameters = JSON.parse(
  await readFile(resolve(directory, 'window-parameters.json'), 'utf8'),
)
const soakDurationMs = Number(process.env.BENCHMARK_SOAK_DURATION_MS ?? 0)
const soakIntervalMs = Number(process.env.BENCHMARK_SOAK_INTERVAL_MS ?? 60_000)
assert.ok(
  Number.isSafeInteger(soakDurationMs) && soakDurationMs >= 0 && soakDurationMs <= 86_400_000,
)
assert.ok(Number.isSafeInteger(soakIntervalMs) && soakIntervalMs >= 1000)
const soakWaves = Number(process.env.BENCHMARK_SOAK_WAVES ?? 0)
assert.ok(Number.isInteger(soakWaves) && soakWaves >= 0 && soakWaves <= 1000)
const result = {
  label,
  parameters: params,
  soakWaves,
  soakDurationMs,
  soakIntervalMs,
  artifactSha256: createHash('sha256')
    .update(await readFile(resolve(dist, 'index.html')))
    .digest('hex'),
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  timestamp: new Date().toISOString(),
  machine: { platform: platform(), release: release(), ramBytes: totalmem(), cpu: cpus()[0].model },
  scope:
    'Production-built ChannelPane and Conversation with deterministic fixture bridge; not real server/provider or native Tauri.',
  engines: {},
}
try {
  for (const [name, engine] of Object.entries(engines)) {
    const browser = await engine.launch({
      headless: true,
      ...(process.env[name.toUpperCase() + '_EXECUTABLE']
        ? { executablePath: process.env[name.toUpperCase() + '_EXECUTABLE'] }
        : {}),
    })
    const page = await browser.newPage({ viewport: params.viewport, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.stack ?? e.message))
    try {
      await page.goto(origin)
      await page
        .waitForFunction(() => window.benchmark && document.querySelector('[data-post-id]'), null, {
          timeout: 10000,
        })
        .catch((e) => {
          throw Error(e.message + '; errors=' + errors.join('; '))
        })
      await page.waitForTimeout(params.settleMs)
      const cdp = name === 'chromium' ? await page.context().newCDPSession(page) : null
      const snapshot = async () => {
        await page.waitForTimeout(params.idleMs)
        const ui = await page.evaluate(() => window.benchmark.metrics())
        if (!cdp) return ui
        await cdp.send('HeapProfiler.collectGarbage')
        return {
          ...ui,
          heapUsedBytes: (await cdp.send('Runtime.getHeapUsage')).usedSize,
          ...(await cdp.send('Memory.getDOMCounters')),
        }
      }
      const switchTo = async (id) => {
        const ms = await page.evaluate(async (id) => {
          const start = performance.now()
          window.benchmark.select(id)
          const expected =
            id === 'task' ? '[data-message-id^="task-"]' : '[data-post-id^="' + id + '-"]'
          while (!document.querySelector('[data-active="' + id + '"] ' + expected)) {
            await new Promise(requestAnimationFrame)
            if (performance.now() - start > 15000)
              throw Error('Thread did not become visible: ' + id)
          }
          await new Promise(requestAnimationFrame)
          await new Promise(requestAnimationFrame)
          return performance.now() - start
        }, id)
        await page.waitForTimeout(params.settleMs)
        return ms
      }
      if (process.env.BENCHMARK_WINDOW_VERIFY === '1') {
        const windowResult = await page.evaluate(() => window.benchmark.verifyWindow())
        await page.evaluate(() => window.benchmark.showHistory())
        await page.getByRole('button', { name: 'Browse earlier messages' }).click()
        await page.getByRole('dialog').waitFor()
        await page.getByRole('button', { name: 'Older', exact: true }).click()
        await page.getByRole('button', { name: 'Newer', exact: true }).click()
        await page.getByRole('button', { name: 'Back to latest' }).click()
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
        await page.reload()
        await page.waitForFunction(() => window.benchmark?.verifyPersistent)
        const persisted = await page.evaluate(() => window.benchmark.verifyPersistent())
        assert.deepEqual(persisted, {
          position: { id: 'safe-row', offset: 3, pixel: 42 },
          otherAccount: null,
        })
        assert.equal(errors.length, 0, errors.join('\n'))
        result.engines[name] = { windowResult, persisted, pagedHistory: true, errors }
        await writeFile(
          resolve(directory, 'results', label + '.json'),
          JSON.stringify(result, null, 2) + '\n',
        )
        console.log(name, JSON.stringify(result.engines[name], null, 2))
        continue
      }
      if (process.env.BENCHMARK_SCROLL_ONLY === '1') {
        const scrollParameters = JSON.parse(
          await readFile(resolve(directory, 'scroll-parameters.json'), 'utf8'),
        )
        result.scrollParameters = scrollParameters
        const natural = async () =>
          page.evaluate(async ({ stepPx, frames }) => {
            const el = window.benchmark.scroller()
            el.scrollTop = el.scrollHeight
            await new Promise(requestAnimationFrame)
            const times = []
            let previous = performance.now()
            for (let i = 0; i < frames; i++) {
              el.dispatchEvent(new WheelEvent('wheel', { deltaY: -stepPx, bubbles: true }))
              el.scrollTop -= stepPx
              await new Promise(requestAnimationFrame)
              const now = performance.now()
              times.push(now - previous)
              previous = now
            }
            return times
          }, scrollParameters)
        const bot = await natural()
        await switchTo('task')
        await page.waitForTimeout(params.idleMs)
        const task = await natural()
        const counts = await snapshot()
        assert.equal(errors.length, 0, errors.join('\n'))
        result.engines[name] = {
          version: browser.version(),
          bot: { ...stats(bot), over33ms: bot.filter((x) => x > 33.4).length },
          task: { ...stats(task), over33ms: task.filter((x) => x > 33.4).length },
          counts,
          samples: { bot, task },
          errors,
        }
        await writeFile(
          resolve(directory, 'results', label + '.json'),
          JSON.stringify(result, null, 2) + '\n',
        )
        console.log(name, JSON.stringify({ ...result.engines[name], samples: undefined }, null, 2))
        continue
      }
      if (process.env.BENCHMARK_VERIFY_ONLY === '1') {
        const anchor = () =>
          page.evaluate(() => {
            const el = window.benchmark.scroller(),
              viewport = el.getBoundingClientRect()
            const row = [...el.querySelectorAll('[data-post-id],[data-message-id]')].find((r) => {
              const b = r.getBoundingClientRect()
              return b.height > 0 && b.bottom > viewport.top && b.top < viewport.bottom
            })
            return {
              id: row?.dataset.postId ?? row?.dataset.messageId ?? null,
              offset: row ? row.getBoundingClientRect().top - viewport.top : null,
            }
          })
        const waitVisible = (id) =>
          page.waitForFunction(
            (id) => {
              const el = window.benchmark.scroller(),
                row = el?.querySelector(
                  '[data-post-id="' + id + '"],[data-message-id="' + id + '"]',
                )
              if (!row) return false
              const r = row.getBoundingClientRect(),
                v = el.getBoundingClientRect()
              return r.height > 0 && r.bottom > v.top && r.top < v.bottom
            },
            id,
            { timeout: 5000 },
          )
        await waitVisible('bot-0-message-' + (params.messagesPerChannel - 1))
        await switchTo('task')
        await waitVisible('task-message-' + (params.taskMessages - 1))
        await page.locator('[data-turn-id="task-message-100"]').evaluate((el) => el.click())
        await waitVisible('task-message-100')
        await page.waitForTimeout(350)
        const saved = await anchor()
        await switchTo('bot-0')
        await switchTo('task')
        await page.waitForTimeout(500)
        const restored = await anchor()
        assert.equal(restored.id, saved.id, 'Task viewport must restore the same logical row')
        assert.ok(
          Math.abs(restored.offset - saved.offset) <= 2,
          'Task viewport must restore the same offset',
        )
        const toggleFind = (open) =>
          page.evaluate(
            (open) =>
              document
                .querySelector('[data-virtual-chat-rows]')
                ?.dispatchEvent(new CustomEvent('ngertiin:chat-find-mode', { detail: open })),
            open,
          )
        await toggleFind(true)
        await page.waitForFunction(
          (count) => document.querySelectorAll('[data-message-id]').length >= count,
          params.taskMessages,
          { timeout: 10000 },
        )
        await toggleFind(false)
        await page.waitForFunction(
          () => document.querySelectorAll('[data-message-id]').length < 40,
          null,
          { timeout: 10000 },
        )
        await switchTo('bot-0')
        await waitVisible('bot-0-message-' + (params.messagesPerChannel - 1))
        const metrics = await snapshot()
        assert.equal(errors.length, 0, errors.join('\n'))
        result.engines[name] = {
          version: browser.version(),
          checks: {
            botLatest: true,
            taskLatest: true,
            offscreenRailJump: true,
            taskAnchor: { saved, restored },
            findModeRelease: true,
          },
          metrics,
          errors,
        }
        await writeFile(
          resolve(directory, 'results', label + '.json'),
          JSON.stringify(result, null, 2) + '\n',
        )
        console.log(name, JSON.stringify(result.engines[name], null, 2))
        continue
      }
      const measureScroll = async () =>
        page.evaluate(async (frames) => {
          const el = window.benchmark.scroller()
          if (!el)
            throw Error(
              'No transcript scroller: ' +
                document.querySelector('[data-active]')?.outerHTML.slice(0, 1000),
            )
          const span = Math.max(0, el.scrollHeight - el.clientHeight)
          const times = []
          let previous = performance.now()
          for (let i = 0; i < frames; i++) {
            el.scrollTop = span * (1 - i / (frames - 1))
            await new Promise(requestAnimationFrame)
            const now = performance.now()
            times.push(now - previous)
            previous = now
          }
          return { frames: times, scrollRange: span }
        }, params.scrollFrames)
      const cold = [],
        warm = []
      const initial = await snapshot()
      cold.push(await switchTo('bot-1'))
      for (let i = 0; i < params.roundTrips; i++) {
        warm.push(await switchTo('bot-0'))
        warm.push(await switchTo('bot-1'))
      }
      const afterWarm = await snapshot()
      // Scroll from bottom through the full timeline, then save reader location and round-trip.
      const botScroll = await measureScroll()
      const anchor = await page.evaluate(() => {
        const el = window.benchmark.scroller()
        el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) * 0.4)
        return el.scrollTop
      })
      await page.waitForTimeout(params.settleMs)
      const anchorView = () =>
        page.evaluate(() => {
          const el = window.benchmark.scroller()
          const top = el.getBoundingClientRect().top
          const row = [...el.querySelectorAll('[data-post-id]')].find((r) => {
            const b = r.getBoundingClientRect()
            return b.bottom > top && b.top < top + el.clientHeight
          })
          return {
            id: row?.dataset.postId ?? null,
            offset: row ? row.getBoundingClientRect().top - top : null,
          }
        })
      const savedView = await anchorView()
      await switchTo('bot-0')
      await switchTo('bot-1')
      await page.waitForTimeout(300)
      const restoredView = await anchorView()
      const restoredAnchor = await page.evaluate(() => window.benchmark.scroller().scrollTop)
      for (let i = 2; i < params.threads; i++) cold.push(await switchTo('bot-' + i))
      const afterDistinct = await snapshot()
      console.log(name, 'completed channel switches', afterDistinct)
      const taskOpen = await switchTo('task')
      const taskLoaded = await snapshot()
      const taskScroll = await measureScroll()
      const streamTimes = await page.evaluate(async (count) => {
        const times = []
        for (let i = 0; i < count; i++) {
          let start = performance.now()
          window.benchmark.stream()
          await new Promise(requestAnimationFrame)
          await new Promise(requestAnimationFrame)
          times.push(performance.now() - start)
        }
        return times
      }, params.streamUpdates)
      await switchTo('bot-' + (params.threads - 1))
      const afterTask = await snapshot()
      const soak = []
      const soakStartedAt = Date.now()
      let lastWaveAt = soakStartedAt
      const checkpoint = async (status, error) => {
        if (!soakDurationMs) return
        await writeFile(
          resolve(directory, 'results', label + '-' + name + '-progress.json'),
          JSON.stringify(
            {
              scope: result.scope,
              label,
              engine: name,
              artifactSha256: result.artifactSha256,
              status,
              startedAt: new Date(soakStartedAt).toISOString(),
              updatedAt: new Date().toISOString(),
              elapsedMs: Date.now() - soakStartedAt,
              targetMs: soakDurationMs,
              intervalMs: soakIntervalMs,
              initial: afterTask,
              samples: soak,
              errors,
              ...(error ? { error } : {}),
            },
            null,
            2,
          ) + '\n',
        )
      }
      await checkpoint('running')
      try {
        for (
          let wave = 0;
          wave < soakWaves || Date.now() - soakStartedAt < soakDurationMs;
          wave++
        ) {
          for (let i = 0; i < params.threads; i++) await switchTo('bot-' + i)
          if (soakDurationMs) await page.evaluate((wave) => window.benchmark.soakTask(wave), wave)
          await switchTo('task')
          await switchTo('bot-' + (params.threads - 1))
          soak.push({ ...(await snapshot()), at: new Date().toISOString() })
          if (soakDurationMs && Date.now() - lastWaveAt > soakIntervalMs + 180_000)
            throw Error('Soak sampling gap exceeded; sleep or suspension invalidated the run')
          lastWaveAt = Date.now()
          assert.equal(errors.length, 0, errors.join('\n'))
          if (soakDurationMs) {
            const current = soak.at(-1)
            assert.ok(
              current.inactiveThreadQueries <= windowParameters.soakMaxInactiveQueries,
              'Inactive cache exceeded budget',
            )
            assert.ok(
              current.nodes <= windowParameters.soakMaxMountedDomNodes,
              'DOM exceeded soak budget',
            )
            if (current.heapUsedBytes !== undefined && afterTask.heapUsedBytes !== undefined)
              assert.ok(
                current.heapUsedBytes - afterTask.heapUsedBytes <=
                  windowParameters.soakMaxPostGcGrowthBytes,
                'Live JS heap exceeded soak guard',
              )
          }
          await checkpoint('running')
          if (soakDurationMs) {
            const remaining = soakDurationMs - (Date.now() - soakStartedAt)
            if (remaining > 0) await page.waitForTimeout(Math.min(remaining, soakIntervalMs))
          }
        }
        await checkpoint('completed')
      } catch (error) {
        await checkpoint('failed', String(error))
        throw error
      }
      assert.equal(errors.length, 0, errors.join('\n'))
      const entry = {
        version: browser.version(),
        soak,
        cold: stats(cold),
        warm: stats(warm),
        botScroll: {
          ...stats(botScroll.frames),
          over33ms: botScroll.frames.filter((n) => n > 33.4).length,
          scrollRange: botScroll.scrollRange,
        },
        taskScroll: {
          ...stats(taskScroll.frames),
          over33ms: taskScroll.frames.filter((n) => n > 33.4).length,
          scrollRange: taskScroll.scrollRange,
        },
        taskOpenMs: taskOpen,
        streamUpdate: stats(streamTimes),
        anchor: {
          saved: anchor,
          restored: restoredAnchor,
          errorPx: Math.abs(anchor - restoredAnchor),
          savedView,
          restoredView,
        },
        snapshots: { initial, afterWarm, afterDistinct, taskLoaded, afterTask },
        samples: {
          cold,
          warm,
          botScroll: botScroll.frames,
          taskScroll: taskScroll.frames,
          streamTimes,
        },
        errors,
      }
      result.engines[name] = entry
      console.log(name, JSON.stringify({ ...entry, samples: undefined }, null, 2))
      await mkdir(resolve(directory, 'results'), { recursive: true })
      await writeFile(
        resolve(directory, 'results', label + '.json'),
        JSON.stringify(result, null, 2) + '\n',
      )
    } catch (error) {
      console.error('page errors', errors)
      throw error
    } finally {
      await browser.close()
    }
  }
} finally {
  server.close()
}
