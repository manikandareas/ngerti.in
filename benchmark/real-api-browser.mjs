import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright'

const origin = process.env.BENCHMARK_API_ORIGIN
const credential = process.env.BENCHMARK_API_SESSION
assert.match(origin ?? '', /^http:\/\/127\.0\.0\.1:\d+\/?$/)
assert.ok(credential)
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
})
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
const errors = []
const requests = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('response', (r) => {
  const url = new URL(r.url())
  if (url.pathname.startsWith('/agent/conversations/'))
    requests.push({ path: url.pathname, status: r.status() })
})
try {
  // Keep the fixture's deterministic providers; replace only its conversation reads with real authenticated HTTP.
  await page.addInitScript(
    ({ credential }) => {
      let bridge
      const request = async (id, params, path = '') => {
        const query = new URLSearchParams(
          Object.entries(params ?? {}).filter(([, value]) => value !== undefined),
        )
        const response = await fetch(
          '/agent/conversations/' + encodeURIComponent(id) + path + '?' + query,
          {
            headers: { Authorization: 'Bearer ' + credential },
          },
        )
        if (!response.ok) throw Error('Conversation read failed: ' + response.status)
        return response.json()
      }
      Object.defineProperty(window, 'api', {
        configurable: true,
        get: () => bridge,
        set: (value) => {
          bridge = new Proxy(value, {
            get(target, key) {
              if (key === 'agentGetConversation')
                return (id, teamId, options) => request(id, { teamId, ...options })
              if (key === 'agentGetConversationMessages')
                return (id, options, teamId) => request(id, { teamId, ...options }, '/messages')
              return Reflect.get(target, key)
            },
          })
        },
      })
    },
    { credential },
  )
  await page.goto(origin)
  await page.waitForSelector('[data-post-id^="bot-0-"]')
  const switches = []
  for (const id of ['bot-1', 'bot-0', 'bot-1', 'bot-0']) {
    const started = Date.now()
    await page.evaluate((id) => window.benchmark.select(id), id)
    await page.waitForSelector('[data-active="' + id + '"] [data-post-id^="' + id + '-"]')
    switches.push({ id, ms: Date.now() - started })
  }
  await page.getByRole('button', { name: 'Browse earlier messages' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  await dialog.locator('[data-post-id^="bot-0-"]').first().waitFor()
  await page.getByRole('button', { name: 'Back to latest' }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.ok(
    requests.some((r) => r.path === '/agent/conversations/bot-0/messages' && r.status === 200),
  )
  assert.equal(errors.length, 0, errors.join('\n'))
  await writeFile(
    new URL('./results/real-api-browser.json', import.meta.url),
    JSON.stringify(
      {
        scope:
          'Real Chromium production ChannelPane with authenticated Hono/Mongo reads; synthetic isolated provider/people; not full workspace',
        switches,
        requests,
        errors,
        pagedHistory: true,
      },
      null,
      2,
    ) + '\n',
  )
  console.log('Real API browser navigation and older-page read passed')
} finally {
  await browser.close()
}
