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
  const maxBytes = 256 * 1024

  if (Number(request.headers.get('content-length')) > maxBytes) throw tooLarge()
  const reader = (request.body as ReadableStream<Uint8Array>).getReader()
  const abort = () => {
    void reader.cancel().catch(() => {
      // Cancellation can race with a stream error.
    })
  }

  signal.addEventListener('abort', abort, { once: true })
  const data = new Uint8Array(maxBytes)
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
      data.set(value, size)
      size += value.byteLength
    }
  } finally {
    signal.removeEventListener('abort', abort)
    reader.releaseLock()
  }
  try {
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(0, size)),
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
  const toolCalls = data.messages.reduce(
    (n, m) => n + (m.role === 'assistant' ? (m.tool_calls?.length ?? 0) : 0),
    0,
  )
  const input =
    Buffer.byteLength(JSON.stringify(canonical(body))) +
    512 +
    64 * data.messages.length +
    256 * (data.tools?.length ?? 0) +
    128 * toolCalls

  if (input > managedLimits.input) throw tooLarge()

  return {
    body,
    input,
    output,
    callId: digest(canonical(body.messages)),
    fingerprint: digest(canonical(body), output),
  }
}
