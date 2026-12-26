import { Hono } from 'hono'
import { z } from 'zod'

import { answerInputRequest } from '@/lib/agent/answer-input-request'
import { AppError } from '@/lib/errors'
import { answerTokens } from '@/lib/push/answers'
import { currentDecision, registeredForAnswers } from '@/lib/push/decision-access'
import { answerPermission } from './agent/permissions'

import type { AnswerGrant } from '@/lib/push/answers'

type Deps = {
  take: (token: string) => Promise<AnswerGrant | null>
  registered: (grant: AnswerGrant) => Promise<boolean>
  permission: (input: { grant: AnswerGrant; decision: 'approved' | 'rejected' }) => Promise<boolean>
  question: (input: { grant: AnswerGrant; text: string }) => Promise<boolean>
}

const token = z.string().min(1).max(200)
const answer = z.union([
  z.strictObject({ token, decision: z.enum(['approved', 'rejected']) }),
  z.strictObject({ token, text: z.string().trim().min(1).max(4_000) }),
])
const expired = () => new AppError(410, 'answer_expired', 'This request is no longer open.')
const invalid = () => new AppError(400, 'invalid_request', 'Invalid answer.')

// The native notification handler has no session secret. Accept only a one-use token in the body.
// Neither the caller nor the URL supplies an account, conversation, or request id.
export function createPushAnswerRoute(deps: Deps) {
  return new Hono().post('/answers', async (c) => {
    c.header('Cache-Control', 'no-store')
    const body = answer.safeParse(await c.req.json().catch(() => null))
    if (!body.success) throw invalid()
    const grant = await deps.take(body.data.token)
    if (!grant || grant.expiresAt <= Date.now() || !(await deps.registered(grant))) throw expired()
    if ('decision' in body.data !== (grant.kind === 'permission')) throw invalid()
    try {
      const done =
        'decision' in body.data
          ? await deps.permission({ grant, decision: body.data.decision })
          : await deps.question({ grant, text: body.data.text })
      if (!done) throw expired()
    } catch (error) {
      // A public caller learns nothing about membership, archives, or the Bot's workspace.
      if (error instanceof AppError && error.status < 500) throw expired()
      throw new AppError(503, 'answer_unavailable', 'The answer could not be delivered.')
    }
    return c.json({ ok: true })
  })
}

export const pushAnswerRoutes = createPushAnswerRoute({
  take: answerTokens.take,
  registered: registeredForAnswers,
  permission: async ({ grant, decision }) => {
    const current = await currentDecision(grant)
    if (
      !current?.actionable ||
      current.expiresAt !== grant.expiresAt ||
      grant.expiresAt <= Date.now()
    )
      return false
    return answerPermission({
      userId: grant.userId,
      sessionId: grant.sessionId,
      waitId: grant.id,
      decision,
      via: 'notification',
    })
  },
  question: async ({ grant, text }) => {
    const current = await currentDecision(grant)
    if (!current?.actionable || !grant.expected || grant.expiresAt <= Date.now()) return false
    await answerInputRequest({
      conversation: current.source,
      userId: grant.userId,
      requestId: grant.id,
      signedIn: false,
      answer: { text, expected: grant.expected },
    })
    return true
  },
})
