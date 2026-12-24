import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PageActions } from './page-actions.ts'
import type { Cdp } from './cli-chromium.ts'

class Page extends PageActions {
  commands: string[] = []
  blocked = false
  constructor() {
    super(
      {
        send: async (method: string) => {
          this.commands.push(method)

          return { data: 'initial' }
        },
      } as unknown as Cdp,
      'tab',
      'session',
    )
    this.replay = { changed: () => {}, cursor: async () => {} }
  }
  protected navigated() {}
  protected async check() {
    return { private: this.blocked, url: 'https://example.test/' }
  }
  emitFrame(data: string) {
    this.screencastFrame(data)
  }
  takeover() {
    this.operator = true
    this.generation++
  }
}
const settle = () => new Promise((resolve) => setImmediate(resolve))

test('one cast keeps the latest frame and discards pending pixels on privacy changes', async () => {
  const page = new Page()

  assert.equal((await page.replayFrame())?.image, 'initial')
  page.emitFrame('old')
  page.emitFrame('discarded')
  page.emitFrame('latest')
  await settle()
  assert.equal((await page.replayFrame())?.image, 'latest')
  assert.deepEqual(page.commands, ['Page.startScreencast', 'Page.captureScreenshot'])
  page.blocked = true
  page.emitFrame('private')
  await settle()
  assert.equal(await page.replayFrame(), undefined)
  assert.equal(page.commands.at(-1), 'Page.stopScreencast')
  page.blocked = false
  assert.equal((await page.replayFrame())?.image, 'initial')
  page.emitFrame('pending')
  page.protectDocument()
  await settle()
  assert.equal(await page.replayFrame(), undefined)
})

test('a takeover during pointer travel cancels the click before dispatch', async () => {
  const page = new Page()

  page.replay!.cursor = async () => page.takeover()
  await assert.rejects(
    page.drive({ team: 'team', session: 'session', action: 'click', point: { x: 120, y: 90 } }),
    /Control has changed/,
  )
  assert.deepEqual(page.commands, [])
})

test('releasing the last consumer stops the cast and ignores late frames', async () => {
  const page = new Page()

  await page.replayFrame()
  page.replay = undefined
  page.releaseCast()
  page.emitFrame('late')
  await settle()
  assert.equal(page.commands.at(-1), 'Page.stopScreencast')
})
