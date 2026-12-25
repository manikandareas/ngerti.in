// Photographs the real workspace components, with sample data, from the website's demo build.
import fs from 'node:fs'
import { resolve, sep } from 'node:path'
import { browser } from '../../scripts/browser.mjs'

const root = resolve('../www/dist/workspace'),
  origin = 'https://local.example',
  out = 'build/got-it/ui/',
  size = {}
fs.mkdirSync(out, { recursive: true })
const chrome = await browser()

async function open(query, width, height) {
  const page = await chrome.newPage({
    viewport: { width, height },
    deviceScaleFactor: 3,
    locale: 'en-US',
    reducedMotion: 'reduce',
  })
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url()),
      path = resolve(root, '.' + decodeURIComponent(url.pathname))
    if (url.origin !== origin || !path.startsWith(root + sep)) return route.abort()
    return route.fulfill({ path }).catch(() => route.abort())
  })
  await page.goto(origin + '/index.html' + query)
  await page.addStyleTag({
    content: `html,body,#root,.demo-feature,.demo-feature>*,.bg-surface-canvas{background:transparent!important}
.demo-pointer,.demo-board h3+div .demo-working{visibility:hidden}.demo-hide{visibility:hidden!important}`,
  })
  await page.waitForTimeout(600)
  const say = async (data) => {
    await page.evaluate(
      (d) => window.postMessage({ light: true, ...d }, location.origin),
      data,
    )
    await page.waitForTimeout(1200)
  }
  const shot = async (name, target, clip) => {
    const el = typeof target === 'string' ? page.locator(target).first() : target
    await el.screenshot({ path: out + name + '.png', omitBackground: true, ...clip })
    const box = await el.boundingBox()
    size[name] = [box.width, box.height]
  }
  return { page, say, shot }
}

// The samples keep the product's own markup. Only their words follow this film's launch.
const reword = (page, words) =>
  page.evaluate((words) => {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walk.nextNode())
      for (const [from, to] of words)
        if (walk.currentNode.textContent.includes(from))
          walk.currentNode.textContent = walk.currentNode.textContent.replace(from, to)
  }, words)
const launch = [
  ['Weekly signup report', 'Clean up the waitlist'],
  ['Plan the next newsletter', 'Write the launch email'],
  ['The welcome email', 'The launch email'],
  ['Pip is writing the December report', 'Pip cleaned up the waitlist'],
  ['sending the welcome email', 'sending the launch email'],
]

try {
  const chat = await open('', 1440, 860)
  await chat.say({ scene: 'assign' })
  const composer = '.bc-container'
  await chat.shot('composer', composer)
  await chat.page.evaluate(() => {
    document.getElementById('root').inert = false
    const box = document.querySelector('[contenteditable=true],textarea')
    box.focus()
  })
  await chat.page.keyboard.type('We launch tomorrow. Can you get us ready?')
  await chat.page.waitForTimeout(300)
  await chat.page.addStyleTag({ content: '*{caret-color:transparent!important}' })
  await chat.shot('composer-typed', composer)
  for (const [i, name] of ['pip', 'nori', 'code'].entries())
    await chat.shot('pill-' + name, chat.page.locator('[class*="group/delegation"]').nth(i))
  // The sent message, as the real bubble shows it
  const bubble = chat.page.locator('.cb-out > div').nth(1)
  await bubble.evaluate((el) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    walk.nextNode().textContent = 'We launch tomorrow. Can you get us ready?'
  })
  await chat.shot('bubble', bubble)
  for (const scene of ['open', 'filter', 'export']) {
    await chat.say({ scene })
    const url = await chat.page
      .locator('canvas.touch-none')
      .evaluate((el) => el.toDataURL('image/png'))
    fs.writeFileSync(`${out}page-${scene}.png`, Buffer.from(url.split(',')[1], 'base64'))
  }
  await chat.say({ scene: 'done', light: false })
  await chat.shot('diff', '.demo-diff')
  await chat.shot('passed', chat.page.getByText('3/3 tests passed').locator('..'))

  const board = await open('?features', 1040, 470)
  await board.say({ feature: 'board', beat: 0 })
  await reword(board.page, launch)
  await board.shot('ticket', '[data-target=ticket] > *')
  await board.page.locator('[data-target=ticket]').evaluate((el) => el.classList.add('demo-hide'))
  await board.page.evaluate(() => {
    for (const el of document.querySelectorAll('.demo-board section > :not(h3)'))
      el.classList.add('demo-hide')
  })
  await board.shot('board', '.demo-board')
  size.columns = await board.page.evaluate(() =>
    [...document.querySelectorAll('.demo-board section')].map((el) => {
      const b = el.getBoundingClientRect(),
        card = el.querySelector(':scope > :not(h3)')?.getBoundingClientRect()
      return [b.x, b.y, b.width, b.height, card?.y ?? 0]
    }),
  )
  const cards = board.page.locator('.demo-board section > :not(h3)')
  await board.page.evaluate(() =>
    document.querySelectorAll('.demo-hide').forEach((el) => el.classList.remove('demo-hide')),
  )
  await board.shot('ticket-next', cards.nth(1))
  await board.say({ feature: 'board', beat: 2 })
  await reword(board.page, launch)
  await board.shot('ticket-running', '[data-target=ticket] > *')
  await board.page.evaluate(() => {
    const [own, other] = ['[data-target=ticket]', '.demo-board section:last-child > :not(h3)'].map(
      (q) => {
        const card = document.querySelector(q),
          b = card.getBoundingClientRect()
        return [...card.querySelectorAll('*')].find((el) => {
          const a = el.getBoundingClientRect()
          return a.width > 12 && a.width < 30 && a.right > b.right - 24 && a.top < b.top + 24
        })
      },
    )
    own.replaceWith(other.cloneNode(true))
  })
  await reword(board.page, [
    ['Clean up the waitlist', 'Fix mobile signup'],
    ['WEB-12', 'WEB-14'],
  ])
  await board.shot('ticket-code', '[data-target=ticket] > *')
  await board.page.addStyleTag({ content: '.demo-working{visibility:visible!important}' })
  await board.shot('chip-board', '.demo-working')

  const desk = await open('?features', 900, 560)
  await desk.say({ feature: 'browser', beat: 0 })
  await desk.page.evaluate(() => {
    const input = document.querySelector('.demo-browser input')
    if (input) input.value = 'https://studio.example/launch/waitlist'
  })
  await desk.shot('browser', '.demo-browser > :last-child')
  size.canvas = await desk.page.evaluate(() => {
    const a = document.querySelector('.demo-browser > :last-child').getBoundingClientRect(),
      b = document.querySelector('.demo-browser canvas').getBoundingClientRect()
    return [b.x - a.x, b.y - a.y, b.width, b.height]
  })
  await desk.say({ feature: 'computers', beat: 2 })
  await desk.shot('chip-cloud', '.demo-working')
  await desk.say({ feature: 'inbox', beat: 1 })
  await reword(desk.page, launch)
  await desk.shot('question', '.demo-inbox > :last-child')
  size.answer = await desk.page
    .getByRole('button', { name: 'Send it now' })
    .evaluate((el) => (({ x, y, width, height }) => [x, y, width, height])(el.getBoundingClientRect()))
  await desk.say({ feature: 'inbox', beat: 3 })
  await reword(desk.page, launch)
  for (let i = 0; i < 3; i++) await desk.shot('chip-' + i, desk.page.locator('.demo-working').nth(i))
  fs.writeFileSync(out + 'size.json', JSON.stringify(size, null, 1))
} finally {
  await chrome.close()
}
