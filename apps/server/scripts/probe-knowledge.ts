// Opt-in live check. Only synthetic content goes to the embeddings provider.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { knowledgeIndex, setupKnowledge } from '@/lib/knowledge/store'
import { knowledgeRoutes } from '@/routes/knowledge'

import type { TeamAuthVariables } from '@/middleware/auth'

assert(config.nodeEnv === 'development' && config.mongoDb === 'ngertiin_knowledge_test')
assert(config.agent.knowledgeEmbeddingKey, 'Set OPENAI_API_KEY on the test server')
const a = randomUUID(),
  b = randomUUID(),
  userId = randomUUID()
const app = new Hono<{ Variables: TeamAuthVariables }>()

app.use('/:team/*', async (c, next) => {
  c.set('teamId', c.req.param('team'))
  c.set('userId', userId)
  await next()
})
app.onError(errorHandler)
app.route('/:team', knowledgeRoutes)
async function send(team: string, path: string, data: object, status = 200) {
  const response = await app.request(`/${team}/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(data),
  })
  const body = await response.json()

  assert.equal(response.status, status, path)

  return body
}

const entry = z.object({ id: z.string().uuid(), chunk_count: z.number() })
const results = z.object({
  results: z.array(
    z.strictObject({
      chunk_id: z.string().uuid(),
      document_id: z.string().uuid(),
      title: z.string(),
      content: z.string(),
      tags: z.array(z.string()),
      score: z.number().min(0).max(1),
    }),
  ),
})
const database = await connectDb()

try {
  await setupKnowledge()
  const query = 'How do I regain access if I forgot my password?'
  const first = entry.parse(
    await send(a, 'contributions', {
      title: 'Account recovery',
      content: 'Use the reset link sent to your verified email address to choose a new password.',
      tags: ['help'],
      teamId: b,
    }),
  )
  const long = entry.parse(
    await send(a, 'contributions', {
      title: 'Gardening',
      content: 'Orchids thrive in dappled sunlight. '.repeat(50),
    }),
  )

  assert(long.chunk_count > 1)
  const other = entry.parse(await send(b, 'contributions', { title: 'Restricted', content: query }))
  const chunks = database.collection('knowledge_chunks')

  assert.equal(await chunks.countDocuments({ teamId: a }), long.chunk_count + 1)
  assert.equal(await chunks.countDocuments({ teamId: b }), 1)
  // Poll the index with a stored vector so refresh lag costs no extra API calls.
  const sample = await chunks.findOne<{ embedding: number[] }>({ teamId: a, documentId: first.id })

  assert(sample)
  const deadline = Date.now() + 30_000

  for (;;) {
    const ready = await chunks
      .aggregate([
        {
          $vectorSearch: {
            index: knowledgeIndex,
            path: 'embedding',
            queryVector: sample.embedding,
            filter: { teamId: { $in: [a, b] } },
            exact: true,
            limit: long.chunk_count + 2,
          },
        },
        { $count: 'total' },
      ])
      .next()

    if (ready?.total === long.chunk_count + 2) break
    assert(Date.now() < deadline, 'Vector index did not catch up with the test documents')
    await Bun.sleep(500)
  }
  const hit = results.parse(await send(a, 'search', { query, top_k: 1, teamId: b })).results

  assert.equal(hit.length, 1)
  assert.equal(hit[0]?.document_id, first.id)
  const second = results.parse(await send(b, 'search', { query })).results

  assert.deepEqual(
    second.map((r) => r.document_id),
    [other.id],
  )
  const issue = { chunk_id: hit[0]?.chunk_id, type: 'outdated', detail: 'Review this sample.' }

  await send(b, 'issues', issue, 404)
  await send(a, 'issues', issue)
  assert.equal(
    await database.collection('knowledge_issues').countDocuments({ teamId: a, userId }),
    1,
  )
  console.log(
    'Verified OpenAI embeddings, multi-chunk storage, semantic ranking, scoped results, cross-team denial and issue persistence.',
  )
} finally {
  try {
    for (const name of ['knowledge_chunks', 'knowledge_issues']) {
      await database.collection(name).deleteMany({ teamId: { $in: [a, b] }, userId })
    }
  } finally {
    await closeDb()
  }
}
