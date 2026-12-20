import { mkdir, writeFile, copyFile, stat } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { browser } from './browser.mjs'

const root = resolve('../www/dist')
const dir = 'build/source'
await stat(resolve(root, 'workspace/index.html')).catch(() => {
  throw Error('Build apps/www including the demo before capturing.')
})
await mkdir(dir, { recursive: true })
await copyFile('../web/public/ngertiin.png', dir + '/mark.png')
await copyFile(
  '../www/node_modules/@fontsource-variable/dm-sans/files/dm-sans-latin-wght-normal.woff2',
  dir + '/dm.woff2',
)
const chrome = await browser()
try {
  const page = await chrome.newPage({
    viewport: { width: 1440, height: 920 },
    reducedMotion: 'reduce',
    deviceScaleFactor: 3,
    locale: 'en-US',
  })
  const origin = 'http://motion.local'
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    const path = resolve(root, '.' + decodeURIComponent(url.pathname))
    if (url.origin !== origin || !path.startsWith(root + sep)) return route.abort()
    return route.fulfill({ path }).catch(() => route.abort())
  })
  page.on('pageerror', (e) => console.error(e.message.slice(0, 150)))
  await page.goto(origin + '/index.html')
  const art = await page.evaluate(() => {
    const pick = (selector) => {
      const el = document.querySelector(selector)?.cloneNode(true)
      if (!el) throw Error('Missing artwork ' + selector)
      el.querySelectorAll('.hidden').forEach((e) => e.removeAttribute('class'))
      return el.outerHTML.replace(/ data-astro-[a-z0-9-]+=""/gi, '')
    }
    const team = ['Milo', 'Pip', 'Nori'].map((name) => pick('#' + name)).join('')
    return {
      team,
      sky: pick('#routine .panorama'),
      desk: pick('#routine .desk'),
      moon: pick('#routine h2 svg'),
      clock: pick('#routine .clock'),
    }
  })
  await writeFile(dir + '/art.json', JSON.stringify(art))
  await page.setViewportSize({ width: 1120, height: 742 })
  await page.goto(origin + '/workspace/index.html')
  await page.evaluate(() => window.postMessage({ scene: 'brief', light: true }, location.origin))
  const editor = page.locator('.atlas-composer').first()
  await editor.waitFor({ timeout: 6000 })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: dir + '/workspace.png', animations: 'disabled' })
  console.log('editor', await editor.boundingBox())
  await page.setViewportSize({ width: 464, height: 320 })
  await page.goto(origin + '/workspace/index.html?briefing')
  const chat = page.locator('.brief-chat')
  for (const [scene, text] of [
    ['night', 'on hold'],
    ['dawn', '32 new signups'],
    ['morning', 'Review email'],
    ['review', 'Studio North'],
  ]) {
    if (scene === 'review') await page.getByText('Review email').click()
    else
      await page.evaluate(
        (scene) => window.postMessage({ scene, light: true }, location.origin),
        scene,
      )
    await chat.getByText(text, { exact: false }).first().waitFor({ timeout: 6000 })
    await page.evaluate(() => document.fonts.ready)
    await chat.screenshot({ path: `${dir}/${scene}.png`, animations: 'disabled' })
    console.log(scene, await chat.boundingBox())
  }
} finally {
  await chrome.close()
}
