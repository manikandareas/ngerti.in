import { expect, test } from 'bun:test'
import { strFromU8, unzipSync } from 'fflate'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { buildAuditEvent, JOURNAL_COLLECTION } from '@/lib/journal'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { workspaceClient } from '../workspace-client'

import type { AuthVariables } from '@/middleware/auth'

const team = '0123456789abcdef01234567'
const userId = 'viewer'
const rooms = [
  {
    sessionId: 'shared',
    title: 'Shared',
    teamId: team,
    userId: 'owner',
    generalAccess: 'none',
    participantIds: [userId],
  },
  {
    sessionId: 'revoked',
    title: 'Confidential title',
    teamId: team,
    userId: 'owner',
    generalAccess: 'none',
  },
]
const event = {
  ...buildAuditEvent({
    type: 'turn_start',
    ts: '2026-07-15T01:00:00.000Z',
    eventId: 'test-shared',
    seq: 1,
    actor: { userId, teamId: team },
    session: {
      conversationId: 'shared',
      requestId: null,
      streamId: null,
      modelId: null,
      toolCallId: null,
    },
    payload: { marker: 'allowed' },
  }),
  sessionId: 'shared',
  contentHot: { marker: 'secret display copy never in export' },
}
let journalDocs: (Omit<typeof event, 'contentHot'> & { contentHot: unknown })[] = [event]

function cursor<T>(rows: T[]) {
  return {
    sort() {
      return this
    },
    limit() {
      return this
    },
    batchSize() {
      return this
    },
    toArray: async () => rows,
    async *[Symbol.asyncIterator]() {
      yield* rows
    },
  }
}

useIdentity({ getTeamMembership: async (_user, id) => (id === team ? { role: 'EDITOR' } : null) })
useDb({
  db: () => ({
    collection: (name: string) => {
      if (name === JOURNAL_COLLECTION)
        return {
          aggregate: (stages: { $match?: unknown; $group?: { maxSeq?: unknown } }[]) =>
            cursor<{ _id: string; maxSeq?: number }>(
              stages[1]?.$group?.maxSeq
                ? [{ _id: 'shared', maxSeq: journalDocs.length }]
                : rooms.map(({ sessionId }) => ({ _id: sessionId })),
            ),
          find: (filter: unknown) => {
            expect(filter).toEqual({
              $or: [{ sessionId: 'shared', seq: { $lte: journalDocs.length } }],
            })

            return cursor(journalDocs)
          },
        }
      if (name === 'agent_conversations') return { find: () => cursor(rooms) }

      return { find: () => cursor([]), findOne: async () => null }
    },
  }),
})

const { registerAgentJournalExportRoute } = await import('./export')
const { registerAgentJournalListRoute } = await import('./list')
const { registerAgentJournalSessionRoute } = await import('./session')

function app() {
  const journal = new Hono<{ Variables: AuthVariables }>()

  journal.onError(errorHandler)
  journal.use('*', async (c, next) => {
    expect(c.req.header('authorization')).toBe('Bearer renderer-session')
    c.set('userId', userId)
    await next()
  })
  registerAgentJournalExportRoute(journal)
  registerAgentJournalListRoute(journal)
  registerAgentJournalSessionRoute(journal)
  const backend = new Hono().route('/agent-journal', journal)

  return new Hono().route(
    '/_workspace',
    workspaceClient((request) => backend.fetch(request)),
  )
}

const headers = { 'x-ngertiin-client': 'workspace', cookie: 'ngertiin_session=renderer-session' }

test('mine audit ZIP keeps verifiable evidence files and excludes revoked conversations and hot content', async () => {
  const response = await app().request(
    `/_workspace/agent-journal/export?scope=mine&teamId=${team}&format=zip`,
    { headers },
  )

  expect(response.status).toBe(200)
  expect(response.headers.get('x-audit-session-count')).toBe('1')
  expect(response.headers.get('x-audit-event-count')).toBe('1')
  const entries = unzipSync(new Uint8Array(await response.arrayBuffer()))

  expect(Object.keys(entries)).toContain('verify.mjs')
  expect(Object.keys(entries)).toContain('SHA256SUMS.txt')
  const manifest = strFromU8(entries['manifest.json']!)

  expect(JSON.parse(manifest).sessions).toMatchObject([
    { sessionId: 'shared', integrity: { chainOk: true } },
  ])
  expect(manifest).not.toContain('Confidential title')
  for (const file of Object.values(entries))
    expect(strFromU8(file)).not.toContain('secret display copy never in export')
})

test('explicit revoked session and former Team access fail instead of falling back to personal audit', async () => {
  for (const scope of ['mine', 'team']) {
    const response = await app().request(
      `/_workspace/agent-journal/export?scope=${scope}&teamId=${team}&sessionId=revoked`,
      { headers },
    )

    expect(response.status).toBe(404)
  }
  for (const path of ['', '/shared', '/export']) {
    const formerTeam = await app().request(
      `/_workspace/agent-journal${path}?scope=mine&teamId=000000000000000000000001`,
      { headers },
    )

    expect(formerTeam.status).toBe(403)
  }
})

test('audit export rejects an oversized snapshot before building the archive', async () => {
  const contentHot = Array<string>(12_000).fill('x'.repeat(1024))

  journalDocs = [1, 2, 3].map((seq) => ({ ...event, seq, contentHot }))
  try {
    const response = await app().request(
      `/_workspace/agent-journal/export?teamId=${team}&format=zip`,
      { headers },
    )

    expect(response.status).toBe(413)
    expect(await response.json()).toMatchObject({ error: { code: 'compliance_export_too_large' } })
  } finally {
    journalDocs = [event]
  }
})
