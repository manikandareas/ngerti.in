import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { accountScoped, setStorageAccount } from '../../accountStorage.ts'
import {
  closeResources,
  openResource,
  panelSpace,
  reopenResource,
  resourceId,
  restorePanel,
  savePanel,
} from './codeTabs.ts'

test('use a sheet until the chat header and resizable tool both fit', () => {
  assert.deepEqual(panelSpace(760), { narrow: true, maxWidth: 320 })
  assert.deepEqual(panelSpace(800), { narrow: false, maxWidth: 320 })
  assert.deepEqual(panelSpace(1024), { narrow: false, maxWidth: 544 })
})

const key = 'code-layout'
const store = new Map<string, string>()

Object.assign(globalThis, {
  window: globalThis,
  localStorage: {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  },
})
beforeEach(() => {
  store.clear()
  setStorageAccount('owner@example.test')
})

test('preview replacement keeps its opener and line reveals reuse the right checkout', () => {
  const root = openResource(restorePanel(key), { kind: 'pulls', repository: '.' })
  const first = openResource(root, { kind: 'file', path: 'a.ts' }, true, { line: 4 })
  const file = { kind: 'file' as const, path: 'b.ts' }
  const second = openResource(first, file, true, { line: 6 })
  const kept = openResource(second, file)
  const same = openResource(kept, file, true, { line: 8, column: 12 })
  const alternate = openResource(
    same,
    { ...file, target: { sessionId: 'side', binding: 'checkout-b' } },
    true,
  )

  assert.equal(same.tabs.length, 2)
  assert.equal(same.tabs[1].line, 8)
  assert.equal(same.tabs[1].column, 12)
  assert.equal(same.preview, undefined)
  assert.equal(alternate.tabs.length, 3)
  assert.notEqual(kept.active, alternate.active)
  const closed = closeResources(alternate, new Set([alternate.active!, kept.active!]))

  assert.equal(closed.active, root.active)
  assert.equal(closed.preview, undefined)
  const last = closeResources({ ...closed, maximized: true }, new Set([root.active!]))

  assert.equal(last.visible, false)
  assert.equal(last.maximized, false)
})

test('the same Flow card restores the requested turn after the run picker changes', () => {
  const diff = { kind: 'diff', selection: { mode: 'run', runId: 'original' } } as const
  const panel = openResource(restorePanel(key), diff)

  Object.assign(panel.tabs[0], { diff: { mode: 'run', runId: 'other' }, hunk: 5, runAt: 1000 })
  savePanel(key, panel)
  const restored = restorePanel(key)

  assert.equal(restored.tabs[0].diff?.runId, 'other')
  assert.equal(restored.tabs[0].runAt, 1000)
  const reopened = openResource(restored, diff)

  assert.equal(reopened.tabs.length, 1)
  assert.equal(reopened.tabs[0].diff, undefined)
  assert.equal(reopened.tabs[0].runAt, undefined)
  assert.equal(reopened.tabs[0].hunk, undefined)
  assert.equal(reopened.tabs[0].reveal, 1)
  assert.equal(reopened.active, resourceId(diff))
})

test('layout restore drops malformed entries individually, including duplicate and unsafe targets', () => {
  const root = openResource(restorePanel(key), { kind: 'pulls', repository: '.' })
  const next = openResource(root, { kind: 'file', path: 'foo/src/main.ts' })
  const outside = { kind: 'file' as const, path: '../sibling/data' }

  store.set(
    accountScoped(key),
    JSON.stringify({
      ...next,
      tabs: [
        null,
        root.tabs[0],
        root.tabs[0],
        { id: resourceId(outside), resource: outside },
        { ...root.tabs[0], folder: 123 },
        { ...root.tabs[0], diff: { mode: 'working', path: '../x' } },
        next.tabs[1],
      ],
    }),
  )
  const restored = restorePanel(key)

  assert.deepEqual(
    restored.tabs.map((row) => row.id),
    next.tabs.map((row) => row.id),
  )
  assert.equal(restored.active, next.active)
})

test('a large saved layout keeps every tab in order, including the active preview past 100', () => {
  let panel = restorePanel(key)

  for (let i = 1; i <= 101; i++) {
    panel = openResource(panel, { kind: 'file', path: `${String(i)}.ts` }, i === 101)
  }
  savePanel(key, panel)
  const restored = restorePanel(key)

  assert.deepEqual(
    restored.tabs.map((tab) => tab.id),
    panel.tabs.map((tab) => tab.id),
  )
  assert.equal(restored.active, panel.active)
  assert.equal(restored.preview, panel.preview)
  assert.equal(restored.tabs.at(-1)?.opener, panel.tabs[99].id)
})

test('reopening preserves the view the user left, including a changed diff selection', () => {
  let panel = openResource(restorePanel(key), { kind: 'files' })

  panel = openResource(panel, { kind: 'file', path: 'src/main.ts' })
  panel = openResource(panel, { kind: 'diff', selection: { mode: 'working' } })
  const [files, file, diff] = panel.tabs

  files.folder = 'src/lib'
  Object.assign(file, { scroll: 390, line: 11, column: 2 })
  Object.assign(diff, {
    diff: { mode: 'run', runId: 'selected', path: 'src/main.ts' },
    runAt: 250,
    hunk: 6,
  })
  const closed = closeResources(panel, new Set(panel.tabs.map((tab) => tab.id)))
  const restored = panel.tabs.reduce(reopenResource, closed)

  assert.deepEqual(restored.tabs, panel.tabs)
  assert.equal(restored.active, diff.id)
  assert.equal(restored.visible, true)
  assert.equal(closeResources(restored, new Set([diff.id])).active, file.id)
})

test('reopen keeps a newer view of the same file and never revives a shell or browser session', () => {
  const initial = openResource(restorePanel(key), { kind: 'file', path: 'test.ts' })
  const original = { ...initial.tabs[0], scroll: 48, line: 12 }
  const current = openResource(initial, original.resource, false, { line: 30 })
  const other = openResource(current, { kind: 'files' })
  const restored = reopenResource(other, original)

  assert.equal(restored.active, original.id)
  assert.equal(restored.tabs.length, 2)
  assert.equal(restored.tabs[0].line, 30)
  assert.equal(restored.tabs[0].scroll, undefined)
  assert.equal(
    reopenResource(restored, {
      id: 'terminal:old',
      resource: { kind: 'terminal', terminalId: 'old' },
    }),
    restored,
  )
  assert.equal(
    reopenResource(restored, {
      id: 'browser:old',
      resource: { kind: 'browser', profile: 'private', tab: 'old' },
      browserAddress: 'http://127.0.0.1/?private',
    }),
    restored,
  )
})

test('a cold launch cannot reopen a shell or persist its address across accounts', () => {
  const root = openResource(restorePanel(key), { kind: 'files' })
  const browser = openResource(root, {
    kind: 'browser',
    tab: crypto.randomUUID(),
    profile: 'private',
  })

  browser.tabs[1].browserAddress = 'http://127.0.0.1:3000/?preview=one-use'
  const terminal = openResource(browser, { kind: 'terminal', terminalId: 'live-process' })

  savePanel(key, terminal)

  const serialized = store.get(accountScoped(key))!

  assert.doesNotMatch(serialized, /one-use|live-process/)
  assert.equal(restorePanel(key).visible, false)
  assert.equal(restorePanel(key).tabs.length, 2)
  setStorageAccount('other@example.test')
  assert.deepEqual(restorePanel(key).tabs, [])
})

test('palette searches retarget the open search tab without storing queries in the layout', () => {
  const search = { kind: 'search' } as const
  const first = openResource(restorePanel(key), search, false, { searchText: 'first' })
  const next = openResource(first, search, false, { searchText: 'private fragment' })

  assert.equal(next.tabs.length, 1)
  assert.equal(next.tabs[0].searchText, 'private fragment')
  assert.equal(next.tabs[0].reveal, 2)
  savePanel(key, next)
  assert.doesNotMatch(store.get(accountScoped(key))!, /private fragment|searchText/)
  assert.equal(restorePanel(key).tabs[0].searchText, undefined)
})
