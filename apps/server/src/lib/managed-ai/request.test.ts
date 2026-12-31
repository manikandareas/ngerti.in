import { expect, test } from 'bun:test'

import { managedLimits } from './catalog'
import { managedRequest } from './request'

const call = (messages: unknown[]) =>
  managedRequest(
    new Request('https://example.invalid', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stream: true, model: 'test', messages }),
    }),
    'test',
  )

test('compact full turns before shortening a large tool result without dropping its call', async () => {
  const system = { role: 'system' as const, content: 'Keep these instructions.' }
  const user = { role: 'user' as const, content: 'Review the article' }
  const assistant = {
    role: 'assistant' as const,
    tool_calls: [
      { type: 'function' as const, id: '1', function: { name: 'read', arguments: '{}' } },
    ],
  }
  const tool = { role: 'tool', tool_call_id: '1', content: 'first' + '頁'.repeat(100000) + 'last' }
  const messages = [
    system,
    { role: 'user' as const, content: 'old' },
    { role: 'assistant' as const, content: 'answer' },
    user,
    assistant,
    tool,
  ]
  const result = await call(messages)
  expect(result.input).toBeLessThanOrEqual(managedLimits.input)
  expect(result.body.messages.slice(0, 3)).toEqual([system, user, assistant])
  expect(result.body.messages.at(-1)?.content).toMatch(/^first.*shortened.*last$/s)
  expect((await call(messages)).callId).toBe(result.callId)
  expect((await call([system, user, assistant, tool])).callId).not.toBe(result.callId)
  expect((await call([system, user])).body.messages).toEqual([system, user])
  await expect(
    call([system, { role: 'user' as const, content: 'x'.repeat(130000) }]),
  ).rejects.toMatchObject({ code: 'managed_context_limit' })
})
