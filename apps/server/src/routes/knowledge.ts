import { Hono } from 'hono'
import { z } from 'zod'

import { contribute, report, search } from '@/lib/knowledge/store'
import { zv } from '@/lib/validate'

import type { TeamAuthVariables } from '@/middleware/auth'

export const knowledgeRoutes = new Hono<{ Variables: TeamAuthVariables }>()

const searchSchema = z.object({
  query: z.string().trim().min(1).max(1600),
  top_k: z.number().int().min(1).max(50).default(5),
})
const issueSchema = z.object({
  type: z.enum(['outdated', 'incorrect', 'missing']),
  chunk_id: z.string().uuid(),
  detail: z.string().trim().min(1).max(4000),
})
const contributionSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(32000),
  tags: z.array(z.string().trim().min(1).max(64)).max(24).default([]),
})

knowledgeRoutes.post('/search', zv('json', searchSchema), async (c) => {
  const { query, top_k } = c.req.valid('json')

  return c.json(await search(c.get('teamId'), query, top_k))
})

knowledgeRoutes.post('/issues', zv('json', issueSchema), async (c) =>
  c.json(await report(c.get('teamId'), c.get('userId'), c.req.valid('json'))),
)

knowledgeRoutes.post('/contributions', zv('json', contributionSchema), async (c) =>
  c.json(await contribute(c.get('teamId'), c.get('userId'), c.req.valid('json'))),
)
