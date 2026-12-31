import { z } from 'zod'

import { digest } from '@/lib/billing/mutation'
import { AppError } from '@/lib/errors'

import { managedLimits } from './catalog'

const invalid = () =>
  new AppError(400, 'managed_request_invalid', 'Unsupported managed model request.')
const tooLarge = () =>
  new AppError(413, 'managed_context_limit', 'Shorten this conversation or its tools.')
const name = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/)
const id = z.string().min(1).max(200)
const text = z.union([
  z.string(),
  z
    .array(z.object({ type: z.literal('text'), text: z.string() }).strict())
    .min(1)
    .max(64)
    .transform((parts) => parts.map((p) => p.text).join('\n')),
])
const call = z
  .object({
    type: z.literal('function'),
    id,
    function: z.object({ name, arguments: z.string() }).strict(),
  })
  .strict()
const message = z.discriminatedUnion('role', [
  z.object({ role: z.literal('system'), content: text }).strict(),
  z.object({ role: z.literal('user'), content: text }).strict(),
  z
    .object({
      role: z.literal('assistant'),
      content: text.nullish(),
      tool_calls: z.array(call).min(1).max(32).optional(),
    })
    .strict(),
  z
    .object({ role: z.literal('tool'), tool_call_id: id, content: text, name: name.optional() })
    .strict(),
])
const tool = z
  .object({
    type: z.literal('function'),
    function: z
      .object({
        name,
        description: z.string().max(12_000).optional(),
        parameters: z.record(z.string(), z.unknown()),
        strict: z.literal(false).optional(),
      })
      .strict(),
  })
  .strict()
const tokens = z.number().int().min(1).max(managedLimits.output)
const schema = z
  .object({
    model: z.string(),
    messages: z.array(message).min(1).max(512),
    stream: z.literal(true),
    stream_options: z.object({ include_usage: z.boolean() }).strict().optional(),
    store: z.literal(false).optional(),
    max_tokens: tokens.optional(),
    max_completion_tokens: tokens.optional(),
    temperature: z.number().min(0).max(2).optional(),
    tools: z.array(tool).max(96).optional(),
    tool_choice: z.enum(['auto', 'none', 'required']).optional(),
    thinking: z
      .object({ type: z.literal('disabled') })
      .strict()
      .optional(),
  })
  .strict()

async function boundedJson(request: Request, signal: AbortSignal) {
  if (
    !/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '') ||
    request.headers.has('content-encoding') ||
    !request.body
  )
    throw invalid()
  // Allow bounded history for compaction. The forwarded input budget stays unchanged.
  const maxBytes = 1024 * 1024

  if (Number(request.headers.get('content-length')) > maxBytes) throw tooLarge()
  const reader = (request.body as ReadableStream<Uint8Array>).getReader()
  const abort = () => {
    void reader.cancel().catch(() => {
      // Cancellation can race with a stream error.
    })
  }

  signal.addEventListener('abort', abort, { once: true })
  const chunks: Uint8Array[] = []
  let size = 0

  try {
    for (;;) {
      if (signal.aborted) throw invalid()
      const { done, value } = await reader.read()

      if (done) break
      if (size + value.byteLength > maxBytes) {
        abort()
        throw tooLarge()
      }
      chunks.push(value)
      size += value.byteLength
    }
  } finally {
    signal.removeEventListener('abort', abort)
    reader.releaseLock()
  }
  try {
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)),
    ) as unknown
  } catch {
    throw invalid()
  }
}

// Rebuild in a stable order so a retry cannot alter the logical operation by
// changing JSON key order, whitespace, headers or transport-only options.
function canonical(value: unknown, depth = 0): unknown {
  if (depth > 24) throw invalid()
  if (Array.isArray(value)) return value.map((item) => canonical(item, depth + 1))
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value)
        .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
        .map((key) => [key, canonical((value as Record<string, unknown>)[key], depth + 1)]),
    )

  return value
}

type Messages = z.infer<typeof schema>['messages']

// Only shorten the outgoing copy. Never split a turn or remove system instructions.
function fitHistory(messages: Messages, budget: number) {
  const cost = (m: Messages[number]) =>
    Buffer.byteLength(JSON.stringify(m)) +
    65 +
    (m.role === 'assistant' ? (m.tool_calls?.length ?? 0) * 128 : 0)
  const sizes = messages.map(cost)
  let excess = sizes.reduce((a, b) => a + b, 0) - 1 - budget
  if (excess <= 0) return { messages, size: budget + excess }

  const latest = messages.findLastIndex((m) => m.role === 'user')
  let start = 0
  for (let i = 1; i <= latest && excess > 0; i++) {
    if (messages[i]!.role !== 'user') continue
    for (; start < i; start++) {
      if (messages[start]!.role !== 'system') excess -= sizes[start]!
    }
  }
  const kept = messages.filter((m, i) => i >= start || m.role === 'system')
  // A single web page can overflow even an otherwise empty turn.
  for (const limit of [8192, 1024, 128]) {
    for (const [i, m] of kept.entries()) {
      if (excess <= 0) break
      if (m.role !== 'tool' || m.content.length <= limit + 64) continue
      const content =
        m.content.slice(0, limit / 2) + '\n[Tool output shortened]\n' + m.content.slice(-limit / 2)
      const shortened = { ...m, content }
      excess -= cost(m) - cost(shortened)
      kept[i] = shortened
    }
  }
  if (excess > 0) throw tooLarge()
  return { messages: kept, size: budget + excess }
}

export async function managedRequest(
  request: Request,
  model: string,
  signal: AbortSignal = request.signal,
) {
  const parsed = schema.safeParse(await boundedJson(request, signal))

  if (!parsed.success) throw invalid()
  const data = parsed.data

  if (data.model !== model)
    throw new AppError(403, 'provider_model_denied', 'Select the current managed model.')
  if (data.max_tokens && data.max_completion_tokens) throw invalid()
  if (!data.messages.some((m) => m.role === 'user')) throw invalid()
  const output = data.max_tokens ?? data.max_completion_tokens ?? managedLimits.output
  const body = {
    model,
    messages: data.messages,
    tools: data.tools?.length ? data.tools : undefined,
    tool_choice: data.tool_choice,
    temperature: data.temperature,
    thinking: { type: 'disabled' },
    stream: true,
    stream_options: { include_usage: true },
  }
  // Charge no estimate: reserve an upper bound for a byte-fallback text
  // tokenizer, including framing for each message, tool definition and call.
  const overhead =
    Buffer.byteLength(JSON.stringify(canonical({ ...body, messages: [] }))) +
    512 +
    256 * (data.tools?.length ?? 0)
  const history = fitHistory(data.messages, managedLimits.input - overhead)
  body.messages = history.messages
  const input = overhead + history.size

  return {
    body,
    input,
    output,
    callId: digest(canonical(data.messages)),
    fingerprint: digest(canonical(body), output),
  }
}
