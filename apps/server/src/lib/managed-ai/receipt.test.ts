import { expect, test } from 'bun:test'

import { readManagedStream } from './receipt'

const model = 'synthetic-flash'
const limits = { model, input: 1000, output: 100 }
const DONE = 'data: [DONE]\n\n'
// OpenAI style: cached details only, without explicit hit or miss counts.
const usage = {
  prompt_tokens: 20,
  completion_tokens: 5,
  total_tokens: 25,
  prompt_tokens_details: { cached_tokens: 12 },
  completion_tokens_details: { reasoning_tokens: 2 },
}
const sse = (data: object) =>
  `data: ${JSON.stringify({ id: 'synthetic-1', model, choices: [], ...data })}\n\n`
const text = (extra: object = {}) =>
  sse({ choices: [{ index: 0, delta: { role: 'assistant', content: 'Hi' } }], ...extra })
const finish = (extra: object = {}) =>
  sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], ...extra })

function read(value: string | Uint8Array<ArrayBuffer>) {
  const sent: unknown[] = []
  const result = readManagedStream(
    new Blob([value]).stream(),
    limits,
    new AbortController().signal,
    (data) => sent.push(data),
  )

  return { sent, result }
}

async function expectUnconfirmed(value: string | Uint8Array<ArrayBuffer>) {
  const { sent, result } = read(value)

  await expect(result).rejects.toThrow()
  // A failed stream must never have forwarded its finish to the client.
  expect(JSON.stringify(sent)).not.toContain('finish_reason":"')
}

test('accepts finish and OpenAI-style usage in one chunk and bills reasoning once', async () => {
  const { sent, result } = read(text({ usage: null }) + finish({ usage }) + DONE)
  const { terminal, usageChunk, receipt } = await result

  expect(sent).toHaveLength(1)
  expect(terminal).toMatchObject({ choices: [{ finish_reason: 'stop' }], usage })
  // Usage already travels on the terminal chunk, so it is not sent twice.
  expect(usageChunk).toBeUndefined()
  expect(receipt).toMatchObject({
    reference: 'synthetic-1',
    model,
    tokens: 25,
    usage: { cached: 12, uncached: 8, output: 5 },
    actual: 12 * 6 + 8 * 300 + 5 * 1200,
  })
})

test('the reasoning share of the completion does not change the charge', async () => {
  for (const completion_tokens_details of [undefined, null, {}, { reasoning_tokens: 5 }]) {
    const { result } = read(
      text() + finish() + sse({ usage: { ...usage, completion_tokens_details } }) + DONE,
    )

    expect((await result).receipt).toMatchObject({ tokens: 25, actual: 8472 })
  }
})

test.each([
  ['another model', text() + finish({ usage, model: 'other-model' }) + DONE],
  ['a changed response id', text() + finish({ usage, id: 'synthetic-2' }) + DONE],
  ['usage from another response', text() + finish() + sse({ usage, id: 'synthetic-2' }) + DONE],
])('rejects provider identity mismatch: %s', async (_name, value) => {
  await expectUnconfirmed(value)
})

test.each<[string, string | Uint8Array<ArrayBuffer>]>([
  ['an empty stream', ''],
  ['only [DONE]', DONE],
  ['a missing [DONE] after confirmed usage', text() + finish({ usage })],
  ['a missing finish', text() + sse({ usage }) + DONE],
  ['a chunk cut mid-JSON', text() + finish({ usage }).slice(0, -20)],
  ['invalid JSON', `${text()}data: {"id":\n\n${finish({ usage })}${DONE}`],
  ['a non-data line', `${text()}event: error\n${finish({ usage })}${DONE}`],
  ['an in-band supplier error', text() + finish({ usage, error: { message: 'boom' } }) + DONE],
  ['content after the finish', finish() + text() + sse({ usage }) + DONE],
  ['invalid UTF-8', new Uint8Array([...new TextEncoder().encode(text()), 0xff, 0x0a])],
])('rejects a truncated or malformed stream: %s', async (_name, value) => {
  await expectUnconfirmed(value)
})

test.each([
  ['identical usage twice', finish() + sse({ usage }) + sse({ usage })],
  ['usage repeated after a combined finish', finish({ usage }) + sse({ usage })],
  [
    'a second, different usage',
    finish() +
      sse({ usage }) +
      sse({ usage: { ...usage, completion_tokens: 6, total_tokens: 26 } }),
  ],
  ['disagreeing cached counts', finish({ usage: { ...usage, prompt_cache_hit_tokens: 11 } })],
  ['a disagreeing miss count', finish({ usage: { ...usage, prompt_cache_miss_tokens: 9 } })],
  ['no cached count at all', finish({ usage: { ...usage, prompt_tokens_details: null } })],
  [
    'more reasoning than completion',
    finish({ usage: { ...usage, completion_tokens_details: { reasoning_tokens: 6 } } }),
  ],
])('rejects duplicated or conflicting final usage: %s', async (_name, value) => {
  await expectUnconfirmed(text() + value + DONE)
})

test('strips supplier internal fields from every chunk that reaches the client', async () => {
  const internal = { x_internal: 'SUPPLIER_SECRET' }
  const { sent, result } = read(
    sse({
      ...internal,
      system_fingerprint: 'SUPPLIER_SECRET',
      choices: [
        {
          index: 0,
          ...internal,
          delta: {
            content: 'Hi',
            reasoning_content: 'SUPPLIER_SECRET',
            tool_calls: [
              { index: 0, id: 'c1', ...internal, function: { name: 'read', ...internal } },
            ],
          },
        },
      ],
    }) +
      finish(internal) +
      sse({
        ...internal,
        usage: {
          ...usage,
          cost: 'SUPPLIER_SECRET',
          prompt_tokens_details: { cached_tokens: 12, ...internal },
          completion_tokens_details: { reasoning_tokens: 2, ...internal },
        },
      }) +
      DONE,
  )
  const { terminal, usageChunk } = await result

  expect(sent).toEqual([
    {
      object: 'chat.completion.chunk',
      id: 'synthetic-1',
      model,
      choices: [
        {
          index: 0,
          delta: {
            content: 'Hi',
            tool_calls: [{ index: 0, id: 'c1', function: { name: 'read' } }],
          },
        },
      ],
    },
  ])
  expect(usageChunk).toMatchObject({ choices: [], usage })
  expect(JSON.stringify([sent, terminal, usageChunk])).not.toContain('SUPPLIER_SECRET')
})
