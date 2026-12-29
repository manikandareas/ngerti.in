import { expect, test } from 'bun:test'

import { replyUpdates } from './dm-reply-preview'

import type { ReplyPreview } from './conversation-change-types'

function make(allowed = () => Promise.resolve(true)) {
  const abort = new AbortController()
  const published: ReplyPreview[] = []
  const preview = replyUpdates('bot', abort.signal, allowed, (data) => published.push(data))
  const draft = {
    kind: 'tool' as const,
    toolCallId: 'call',
    title: 'channel_post',
    status: 'pending',
    rawInput: { text: 'Hello' },
  }
  const send = (update: Partial<Parameters<typeof preview.observe>[0]> = {}) =>
    preview.observe({ ...draft, ...update })

  return { send, abort, published, close: () => preview.close() }
}

test('only explicit top-level DM answer text reaches the owner, and completion closes that draft', async () => {
  const { send, published, close } = make()

  send({ title: 'create_thread' })
  send({ mcpToolId: 'mcp__other__channel_post' })
  send({ parentToolUseId: 'parent' })
  send({ subagent: true })
  send({ rawInput: { text: 'Private', command: 'unexpected' } })
  send({ rawInput: { text: 'API key tkey_0synthetic0fixture0only1' } })
  await Bun.sleep(20)
  expect(published).toHaveLength(0)
  send()
  await Bun.sleep(110)
  expect(published[0]).toMatchObject({ botId: 'bot', text: 'Hello' })
  send({ title: '', rawInput: { text: 'Hello again' } })
  send({ toolCallId: 'different', status: 'failed' })
  send({ rawInput: { text: 'Unrelated' } })
  await Bun.sleep(110)
  expect(published[1]).toEqual({ ...published[0]!, text: 'Hello again' })
  send({ status: 'completed' })
  close()
  expect(published[2]).toEqual({ ...published[0]!, text: '', posted: true })
  expect(published).toHaveLength(3)
})

test('a revoked binding, cancellation, failed delivery or close cannot leave a draft visible', async () => {
  for (const action of ['abort', 'failed', 'closed', 'revoked']) {
    let allowed = true
    const { send, abort, published, close } = make(() => Promise.resolve(allowed))

    send({ rawInput: { text: action === 'revoked' ? 'Hello' : 'a'.repeat(2800) } })
    await Bun.sleep(20)
    expect(published[0]?.text.length).toBe(action === 'revoked' ? 5 : 2000)
    if (action === 'abort') abort.abort()
    if (action === 'failed') send({ status: 'failed' })
    if (action === 'closed') close()
    if (action === 'revoked') {
      allowed = false
      send({ rawInput: { text: 'Hello again' } })
      await Bun.sleep(115)
      expect(published[1]?.text).toBe('')
    }
    close()
    expect(published).toEqual([published[0]!, { botId: 'bot', id: published[0]!.id, text: '' }])
  }
})

test('a cancelled turn ignores even a late successful permission check', async () => {
  const gate = Promise.withResolvers<boolean>()
  const { abort, send, published, close } = make(() => gate.promise)

  send()
  await Bun.sleep(15)
  abort.abort()
  gate.resolve(true)
  await Bun.sleep(15)
  expect(published).toHaveLength(0)
  close()
})
