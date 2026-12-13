import assert from 'node:assert/strict'
import test from 'node:test'

import { previewWorkspaceBotImport, workspaceBotImport } from './workspace-bot-import.ts'

const base = '/_workspace/agent/bot-imports'
const target = { teamId: '0123456789abcdef01234567', runtimeId: 'local-fixture', agentRuntime: 'codex' }
const id = 'a'.repeat(64)

test('Bot import previews the selected ZIP without copying it, then applies that batch', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const archive = new File(['fixture'], 'bot-export.zip', { type: 'application/zip' })
  const preview = { id, manifest: { bots: [], chats: [] }, items: [] }
  const selection = { botKeys: ['demo'], chatKeys: [], enableSchedules: false, scheduleActivationConfirmed: false }
  const calls: string[] = []
  let cancel = false
  const input = Object.assign(new EventTarget(), {
    type: '',
    accept: '',
    files: [archive],
    click() { this.dispatchEvent(new Event(cancel ? 'cancel' : 'change')) },
  })

  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => input } })
  globalThis.fetch = (async (url, init) => {
    const route = new URL(String(url), 'http://example.test')

    calls.push(`${init?.method} ${route.pathname}`)
    for (const [key, value] of Object.entries(target)) assert.equal(route.searchParams.get(key), value)
    if (route.pathname === `${base}/preview`) {
      assert.equal(init?.body, archive)
      assert.equal(new Headers(init?.headers).get('content-type'), 'application/zip')
      if (calls.length > 1) assert.match(route.searchParams.get('copyId') ?? '', /^[a-f0-9-]{36}$/u)
      else assert.equal(route.searchParams.get('copyId'), null)

      return Response.json(preview)
    }
    if (route.pathname.endsWith('/apply')) {
      assert.deepEqual(JSON.parse(String(init?.body)), selection)

      return Response.json({ ...preview, running: true })
    }
    assert.equal(route.pathname, `${base}/${id}`)

    return Response.json(preview)
  }) as typeof fetch

  try {
    assert.deepEqual(await workspaceBotImport.agentChooseBotImport(target), preview)
    assert.equal(input.accept, '.zip,application/zip')
    assert.deepEqual(await previewWorkspaceBotImport(target, archive, true), preview)
    assert.deepEqual(await workspaceBotImport.agentGetBotImportStatus(target, id), preview)
    assert.deepEqual(await workspaceBotImport.agentApplyBotImport(target, id, selection), { ...preview, running: true })
    cancel = true
    assert.equal(await workspaceBotImport.agentChooseBotImport(target), null)
    const oversized = new File([], 'too-large.zip')

    Object.defineProperty(oversized, 'size', { value: 101 * 1024 * 1024 })
    await assert.rejects(previewWorkspaceBotImport(target, oversized), /100 MiB/)
    assert.deepEqual(calls, [
      `POST ${base}/preview`, `POST ${base}/preview`, `GET ${base}/${id}`, `POST ${base}/${id}/apply`,
    ])
  } finally {
    globalThis.fetch = originalFetch
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument)
    else Reflect.deleteProperty(globalThis, 'document')
  }
})

test('Bot export instructions download as SKILL.md', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  let clicked = false
  const link = { href: '', download: '', click() { clicked = true }, remove() {} }

  Object.defineProperty(globalThis, 'document', {
    configurable: true, value: { createElement: () => link, body: { append() {} } },
  })
  globalThis.fetch = (async (url, init) => {
    assert.equal(url, `${base}/export-skill`)
    assert.equal(init?.method, 'GET')

    return new Response('# Export instructions', { headers: { 'content-type': 'text/plain' } })
  }) as typeof fetch
  try {
    await workspaceBotImport.agentSaveGrokExportSkill()
    assert.equal(link.download, 'SKILL.md')
    assert.equal(clicked, true)
    assert.match(link.href, /^blob:/u)
  } finally {
    globalThis.fetch = originalFetch
    if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument)
    else Reflect.deleteProperty(globalThis, 'document')
  }
})
