import { browser } from '../../scripts/browser.mjs'
import { resolve, sep } from 'node:path'
import fs from 'node:fs'
export async function view() {
  const root = resolve('../../build/we-final/snapshot/app'),
    origin = 'https://local.example',
    chrome = await browser()
  const page = await chrome.newPage({
    viewport: { width: 932, height: 715 },
    deviceScaleFactor: 2,
    locale: 'en-US',
    reducedMotion: 'reduce',
  })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url()),
      path = resolve(root, '.' + decodeURIComponent(url.pathname))
    if (url.origin !== origin || !path.startsWith(root + sep)) return route.abort()
    return route
      .fulfill({
        path:
          url.pathname === '/mobile-signup.mp4'
            ? resolve('../../../www/public/mobile-signup.mp4')
            : path,
      })
      .catch(() => route.abort())
  })
  page.on('pageerror', (e) => console.log(e.message.slice(0, 120)))
  await page.goto(origin + '/index.html')
  await page.waitForTimeout(500)
  await page.addStyleTag({
    content:
      fs.readFileSync('north.css', 'utf8') +
      ' #studio-data{position:fixed;transform:none;top:0;left:0;z-index:-1} @font-face{font-family:DM;src:url(data:font/woff2;base64,' +
      fs.readFileSync(
        '../../../www/node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2',
        'base64',
      ) +
      ')} ',
  })
  await page.evaluate(() => document.fonts.ready)
  const goto = async (scene, width = 932) => {
    await page.setViewportSize({ width, height: 715 })
    await page.evaluate(
      (scene) => window.postMessage({ scene, light: true }, location.origin),
      scene,
    )
    await page.waitForTimeout(520)
    if (scene === 'brief') {
      await page.evaluate(() => window.typeBrief())
      await page.waitForTimeout(230)
    }
  }
  return { page, chrome, goto }
}
