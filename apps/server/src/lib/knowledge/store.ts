import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { db, withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { dimensions, embed, model, splitKnowledge } from './embeddings'

type Entry = { title: string; content: string; tags: string[] }
type Chunk = Entry & {
  _id: string
  documentId: string
  teamId: string
  userId: string
  position: number
  embedding: number[]
  createdAt: Date
}
type Report = { type: 'outdated' | 'incorrect' | 'missing'; chunk_id: string; detail: string }
type Issue = Report & { _id: string; teamId: string; userId: string; createdAt: Date }
const chunks = () => db().collection<Chunk>('knowledge_chunks')
const issues = () => db().collection<Issue>('knowledge_issues')

export const knowledgeIndex = `knowledge_${model}_${String(dimensions)}_v1`
const unavailable = () =>
  new AppError(503, 'knowledge_unavailable', 'Team knowledge search is unavailable.')

function indexStatus() {
  return chunks()
    .aggregate<{ queryable: boolean; status: string }>(
      [{ $listSearchIndexes: { name: knowledgeIndex } }],
      { maxTimeMS: 5000 },
    )
    .next()
}

// Provision explicitly. Existing deployments without mongot can still start,
// and a key configured for voice alone never causes a paid embedding request.
export async function setupKnowledge() {
  await chunks().createIndex({ teamId: 1, documentId: 1, position: 1 }, { unique: true }, {})
  await issues().createIndex({ teamId: 1, chunk_id: 1, createdAt: -1 })
  if (!(await indexStatus())) {
    await chunks().createSearchIndex({
      name: knowledgeIndex,
      type: 'vectorSearch',
      definition: {
        fields: [
          { type: 'vector', path: 'embedding', numDimensions: dimensions, similarity: 'cosine' },
          { type: 'filter', path: 'teamId' },
        ],
      },
    })
  }
  const deadline = Date.now() + 120_000

  while (Date.now() < deadline) {
    const current = await indexStatus()

    if (current?.queryable) return
    if (current?.status === 'FAILED') break
    await Bun.sleep(500)
  }
  throw unavailable()
}

async function embeddingKey() {
  const key = config.agent.knowledgeEmbeddingKey

  if (!key) throw unavailable()
  const status = await indexStatus().catch(() => null)

  if (!status?.queryable) throw unavailable()

  return key
}

export async function contribute(teamId: string, userId: string, entry: Entry) {
  const key = await embeddingKey()
  const parts = splitKnowledge(entry.content)
  const vectors = await embed(
    parts.map((text) => `${entry.title}\n${text}`),
    key,
  )
  const documentId = randomUUID()
  const createdAt = new Date()
  const rows = parts.map((content, position) => {
    const embedding = vectors[position]

    if (!embedding) throw unavailable()

    return {
      _id: randomUUID(),
      documentId,
      teamId,
      userId,
      createdAt,
      position,
      content,
      title: entry.title,
      tags: entry.tags,
      embedding,
    }
  })

  await withTransaction(async (session) => {
    await chunks().insertMany(rows, { session })
  })

  return { id: documentId, chunk_count: rows.length }
}

export async function search(teamId: string, query: string, limit: number) {
  const [queryVector] = await embed([query], await embeddingKey())
  const results = await chunks()
    .aggregate(
      [
        {
          $vectorSearch: {
            index: knowledgeIndex,
            queryVector,
            path: 'embedding',
            filter: { teamId },
            limit,
            numCandidates: limit * 20,
          },
        },
        // Recheck the source document after the asynchronously updated vector index.
        { $match: { teamId } },
        {
          $project: {
            _id: 0,
            chunk_id: '$_id',
            document_id: '$documentId',
            content: 1,
            title: 1,
            tags: 1,
            score: { $meta: 'vectorSearchScore' },
          },
        },
      ],
      { maxTimeMS: 10000 },
    )
    .toArray()
    .catch(() => {
      throw unavailable()
    })

  return { results }
}

export async function report(teamId: string, userId: string, issue: Report) {
  const found = await chunks().findOne({ _id: issue.chunk_id, teamId }, { projection: { _id: 1 } })

  if (!found) throw new AppError(404, 'knowledge_chunk_not_found', 'Knowledge entry not found.')
  const id = randomUUID()

  await issues().insertOne({ ...issue, _id: id, teamId, userId, createdAt: new Date() })

  return { id }
}
