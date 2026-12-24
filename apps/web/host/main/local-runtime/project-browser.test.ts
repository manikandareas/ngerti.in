import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ProjectBrowserPool } from './project-browser.ts'
import { ProjectPage } from './project-page.ts'
import type { BrowserInput, BrowserOutput } from '../../../src/api/project-browser.ts'
import type { Cdp } from './cli-chromium.ts'

const init = {
  type: 'open' as const,
  team: 'team',
  session: 'session',
  scope: 'agent:view',
  tab: '1',
  profile: 'task' as const,
}

function setup() {
  const pool = new ProjectBrowserPool(() => assert.fail('no browser needed'))
  const page = new ProjectPage(
    init,
    1,
    { send: async () => ({}), listeners: new Set() } as unknown as Cdp,
    'target',
    'cdp',
  )

  pool.registerAgent(page)
  const watch = async () => {
    const seen: BrowserOutput[] = []
    const state = { ended: false }
    const viewer = await pool.attach(
      init,
      (output) => seen.push(output),
      () => {
        state.ended = true
      },
    )

    return { seen, state, viewer }
  }

  return { pool, page, watch }
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))
const takeOver: BrowserInput = { type: 'handoff', agent: false }

test('two viewers of one agent tab share it, and the last to leave detaches it', async () => {
  const { page, watch } = setup()
  const desktop = await watch()
  const web = await watch()

  assert.deepEqual(desktop.seen, [{ type: 'ready', restored: true }])
  assert.deepEqual(web.seen, [{ type: 'ready', restored: true }])

  web.viewer.send(takeOver)
  await settle()
  assert.deepEqual(desktop.seen.at(-1), { type: 'control', agent: false })
  assert.deepEqual(web.seen.at(-1), { type: 'control', agent: false })

  desktop.viewer.close(false)
  desktop.viewer.close(false)
  assert.equal(page.active, true)
  web.viewer.close(false)
  assert.equal(page.active, false)
  // Leaving never hands the user's control back to the agent.
  assert.equal(page.userControlled, true)

  const again = await watch()

  assert.deepEqual(again.seen, [{ type: 'ready', restored: true }])
})

test('closing an agent tab ends every viewer', async () => {
  const { pool, page, watch } = setup()
  const viewers = [await watch(), await watch()]

  pool.forgetAgent(page)
  assert.deepEqual(
    viewers.map(({ state }) => state.ended),
    [true, true],
  )
  await assert.rejects(watch(), /Tab unavailable/)
})
