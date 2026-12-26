import { expect, test } from 'bun:test'
import { errorHandler } from '@/lib/errors'
import { createPushAnswerRoute } from './push-answers'
import type { AnswerGrant } from '@/lib/push/answers'

const grant: AnswerGrant = {
  userId: 'owner',
  teamId: 'team',
  sessionId: 'bot',
  deviceId: 'phone',
  registrationId: 'registered',
  authSessionId: 'sign-in',
  kind: 'permission',
  id: 'wait',
  expiresAt: Date.now() + 10000,
}

function setup(current: AnswerGrant | null, registered = true) {
  const answered: unknown[] = []
  let left = current
  const app = createPushAnswerRoute({
    take: async () => {
      const value = left
      left = null
      return value
    },
    registered: async () => registered,
    permission: async (input) => {
      answered.push(input)
      return true
    },
    question: async (input) => {
      answered.push(input)
      return true
    },
  })
  app.onError(errorHandler)
  const post = (body: Record<string, unknown>) =>
    app.request('/answers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'opaque', ...body }),
    })
  return { answered, post }
}

test('a body token answers exactly one permission, including simultaneous taps', async () => {
  const { answered, post } = setup(grant)
  const replies = await Promise.all([
    post({ decision: 'rejected' }),
    post({ decision: 'approved' }),
  ])
  expect(replies.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 410])
  expect(answered).toHaveLength(1)
  expect(answered[0]).toMatchObject({ grant })
  expect(replies[0]?.headers.get('cache-control')).toBe('no-store')
  const gone = replies.find((r) => r.status === 410)!
  expect(await gone.json()).toMatchObject({ error: { code: 'answer_expired' } })
})

test('a revoked phone or expired grant cannot act, and a text reply cannot approve', async () => {
  for (const blocked of [setup(grant, false), setup(null), setup({ ...grant, expiresAt: 0 })]) {
    expect((await blocked.post({ decision: 'approved' })).status).toBe(410)
    expect(blocked.answered).toEqual([])
  }
  const wrong = setup(grant)
  expect((await wrong.post({ text: 'yes' })).status).toBe(400)
  expect(wrong.answered).toEqual([])
})

test('only a single bounded text answer can reach the question', async () => {
  const question = { ...grant, kind: 'question' as const }
  const { answered, post } = setup(question)
  for (const body of [
    { text: '' },
    { text: '   ' },
    { text: 'x'.repeat(4001) },
    { text: 'yes', decision: 'approved' },
    { text: 'yes', sessionId: 'another' },
  ])
    expect((await post(body)).status).toBe(400)
  expect((await post({ text: ' yes ' })).status).toBe(200)
  expect(answered).toEqual([{ grant: question, text: 'yes' }])
})
