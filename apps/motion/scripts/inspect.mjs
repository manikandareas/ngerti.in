import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'
import { browser } from './browser.mjs'
import { width, height, seconds, dir, format } from './formats.mjs'

const times = process.argv.slice(3).map(Number)
if (!times.length) for (let i = 0; i < seconds; i += 0.25) times.push(i)
const out = 'build/frames/' + format
await mkdir(out, { recursive: true })
const chrome = await browser()
try {
  const page = await chrome.newPage({
    viewport: { width, height },
    deviceScaleFactor: process.env.FULL ? 1 : 0.5,
  })
  page.on('pageerror', (err) => console.error(err.message.slice(0, 250)))
  await page.goto(pathToFileURL(dir + '/index.html').href)
  await page.waitForFunction(
    (id) => !!window.__timelines?.[id],
    format === 'send' ? 'send' : 'morning',
    { timeout: 4000 },
  )
  await page.evaluate(() => document.fonts.ready)
  for (const t of times) {
    await page.evaluate(
      ([t, id]) => {
        window.__timelines[id].seek(t)
      },
      [t, format === 'send' ? 'send' : 'morning'],
    )
    await page.screenshot({ path: `${out}/${String(Math.round(t * 1000)).padStart(5, '0')}.png` })
  }
} finally {
  await chrome.close()
}
