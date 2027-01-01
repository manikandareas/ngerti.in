import { z } from 'zod'

import { AppError } from '@/lib/errors'

export const dimensions = 1536
export const model = 'text-embedding-3-small'

const reply = z.object({
  data: z.array(
    z.object({
      index: z.number().int().nonnegative(),
      embedding: z.array(z.number().finite()).length(dimensions),
    }),
  ),
})

// Split by code point so no chunk cuts a surrogate pair. Even four bytes per
// character plus the title stays within the embedding model's per-input limit.
export function splitKnowledge(content: string) {
  const points = Array.from(content)
  const chunks: string[] = []

  for (let start = 0; start < points.length;) {
    let end = Math.min(start + 1200, points.length)

    if (end < points.length) {
      for (let i = end; i > start + 800; i--) {
        if (/\s/u.test(points[i - 1] ?? '')) {
          end = i
          break
        }
      }
    }
    const part = points.slice(start, end).join('')

    if (part.trim()) chunks.push(part)
    start = end
  }

  return chunks
}

export async function embed(input: string[], apiKey: string) {
  const error = new AppError(
    503,
    'knowledge_embedding_unavailable',
    'Knowledge could not be embedded.',
  )
  const response = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model, input, dimensions, encoding_format: 'float' }),
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  }).catch(() => null)

  if (!response?.ok) {
    await response?.body?.cancel().catch(() => null)
    throw error
  }
  const parsed = reply.safeParse(await response.json().catch(() => null))

  if (!parsed.success || parsed.data.data.length !== input.length) throw error

  return parsed.data.data
    .toSorted((a, b) => a.index - b.index)
    .map((row, i) => {
      if (row.index !== i || !row.embedding.some((n) => n !== 0)) throw error

      return row.embedding
    })
}
