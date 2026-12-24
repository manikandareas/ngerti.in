import { z } from 'zod'

import { flashTariff } from '@/lib/metering/journal'

import type { Hold } from '@/lib/billing/records'

const count = z.number().int().nonnegative().max(1_000_000)
const usageFields = z.object({
  prompt_tokens: count,
  completion_tokens: count,
  total_tokens: count,
  prompt_cache_hit_tokens: count.optional(),
  prompt_cache_miss_tokens: count.optional(),
  prompt_tokens_details: z.object({ cached_tokens: count.optional() }).nullish(),
  completion_tokens_details: z.object({ reasoning_tokens: count.optional() }).nullish(),
})
const chunk = z.object({
  id: z.string().regex(/^[a-zA-Z0-9_.:-]{1,200}$/),
  model: z.string(),
  created: count.or(z.number().int().positive()).optional(),
  choices: z
    .array(
      z.object({
        index: z.literal(0),
        delta: z.object({
          role: z.literal('assistant').optional(),
          content: z.string().nullish(),
          tool_calls: z
            .array(
              z.object({
                index: z.number().int().nonnegative().max(31),
                id: z.string().optional(),
                type: z.literal('function').optional(),
                function: z
                  .object({ name: z.string().optional(), arguments: z.string().optional() })
                  .optional(),
              }),
            )
            .max(32)
            .optional(),
        }),
        finish_reason: z.enum(['stop', 'length', 'tool_calls', 'content_filter']).nullish(),
      }),
    )
    .max(1),
  usage: usageFields.nullish(),
  error: z.never().optional(),
})

type Limits = { model: string; input: number; output: number }
const incomplete = () => new Error('Unconfirmed managed usage')

function confirmedCache(data: z.infer<typeof usageFields>) {
  const input = data.prompt_tokens
  const detailed = data.prompt_tokens_details?.cached_tokens
  const cached = data.prompt_cache_hit_tokens ?? detailed

  if (cached === undefined || cached > input || (detailed ?? cached) !== cached) throw incomplete()
  const uncached = input - cached

  if ((data.prompt_cache_miss_tokens ?? uncached) !== uncached) throw incomplete()

  return { cached, uncached }
}

function readUsage(data: z.infer<typeof usageFields>, limits: Limits) {
  const { prompt_tokens: input, completion_tokens: output, total_tokens: tokens } = data
  const { cached, uncached } = confirmedCache(data)
  const reasoning = data.completion_tokens_details?.reasoning_tokens ?? 0

  if (!input || tokens !== input + output || reasoning > output) throw incomplete()
  // Completion already includes any reasoning tokens. Supplier invoice cost
  // is separate from this tariff and is never inferred from customer debits.

  return {
    tokens,
    actual: flashTariff(cached, uncached, output),
    usage: { cached, uncached, output },
    // Consistent final evidence must still settle. The ledger caps the charge
    // at the reservation and attributes any overage to the platform.
    ...(input > limits.input || output > limits.output ? { exceededLimit: true as const } : {}),
  }
}

// A single, bounded SSE reader handles split UTF-8 sequences and CRLF. A
// truncated stream must not present a terminal event to Pi.
async function* events(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
  const reader = body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const abort = () => {
    void reader.cancel().catch(() => {
      // Cancellation can race with a stream error.
    })
  }

  signal.addEventListener('abort', abort, { once: true })
  let pending = ''
  let size = 0

  try {
    for (;;) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()

      if (done) return
      size += value.byteLength
      if (size > 12 * 1024 * 1024) throw incomplete()
      pending += decoder.decode(value, { stream: true })
      let i

      while ((i = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, i).trimEnd()

        pending = pending.slice(i + 1)
        if (!line || line.startsWith(':')) continue
        if (line.length > 256 * 1024 || !line.startsWith('data:')) throw incomplete()
        yield line.slice(5).trim()
      }
      if (pending.length > 256 * 1024) throw incomplete()
    }
  } finally {
    signal.removeEventListener('abort', abort)
    abort()
    reader.releaseLock()
  }
}

type StreamState = {
  reference?: string
  terminal?: unknown
  receipt?: NonNullable<Hold['receipt']>
  usageChunk?: unknown
}

function acceptFrame(
  state: StreamState,
  event: string,
  limits: Limits,
  send: (data: unknown) => void,
) {
  const data = chunk.parse(JSON.parse(event))

  if (
    data.model !== limits.model ||
    (state.reference && state.reference !== data.id) ||
    state.receipt
  )
    throw incomplete()
  state.reference = data.id
  const choice = data.choices[0]
  const frame = { object: 'chat.completion.chunk', ...data }

  if (choice) {
    if (state.terminal) throw incomplete()
    if (choice.finish_reason) state.terminal = frame
    else send(frame)
  }
  if (data.usage) {
    if (!state.terminal) throw incomplete()
    state.receipt = {
      ...readUsage(data.usage, limits),
      reference: data.id,
      at: new Date(),
      model: limits.model,
      tariff: 'flash-v1',
    }
    if (!choice) state.usageChunk = frame
  }
}

export async function readManagedStream(
  body: ReadableStream<Uint8Array>,
  limits: Limits,
  signal: AbortSignal,
  send: (data: unknown) => void,
) {
  const state: StreamState = {}

  for await (const event of events(body, signal)) {
    signal.throwIfAborted()
    if (event === '[DONE]') {
      const { terminal, usageChunk, receipt } = state

      if (!terminal || !receipt) throw incomplete()

      return { terminal, usageChunk, receipt }
    }
    acceptFrame(state, event, limits, send)
  }
  throw incomplete()
}
