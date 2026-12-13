import { expect, test } from 'bun:test'
import { portableForkMessages } from './forks'
import type { AgentMessage } from '../db/shared'

const message = (id: string, role: AgentMessage['role'], parts: unknown[]) =>
  ({ messageId: id, role, parts }) as AgentMessage

test('portable fork history keeps ordered visible turns but never copies native tools, transfers or approvals', async () => {
  const rows = [
    message('assistant', 'assistant', [
      { type: 'text', text: 'Result' },
      { type: 'tool-shell', input: { command: 'private' } },
      { type: 'reasoning', text: 'internal' },
    ]),
    message('user', 'user', [
      { type: 'text', text: 'Request' },
      { type: 'file', url: 'source-transfer' },
    ]),
  ]

  expect(await portableForkMessages(rows)).toEqual({
    messages: [
      { id: 'user', role: 'user', parts: [{ type: 'text', text: 'Request' }] },
      { id: 'assistant', role: 'assistant', parts: [{ type: 'text', text: 'Result' }] },
    ],
    omitted: false,
  })
  expect(
    await portableForkMessages([
      rows[0]!,
      message('huge', 'user', [{ type: 'text', text: 'x'.repeat(512_001) }]),
    ]),
  ).toEqual({
    messages: [{ id: 'assistant', role: 'assistant', parts: [{ type: 'text', text: 'Result' }] }],
    omitted: true,
  })
})
