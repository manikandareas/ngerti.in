import { OPENAB_PERMISSION_DECISION_TIMEOUT_MS } from '@/lib/claude-code-preview/permission-timeout'
import { hashToken } from '@/lib/oauth/tokens'

import { parseFrame } from './turn-outcome'
import type { PushConversation } from './notification-identity'
import type { NotifiableRun } from './turn-outcome'
import type { InputRequest } from '@/lib/agent/db/pending-decision'

export type PushDecision =
  | { kind: 'permission'; id: string; expiresAt: string; answerToken?: string }
  | { kind: 'question'; id: string; expiresAt?: string; answerToken?: string }

/** A line of text must be a complete answer. Never shortcut a credential or an installation card. */
export function simpleQuestion(item: InputRequest, now: number): boolean {
  return (
    item.status === 'open' &&
    !item.id.startsWith('website-') &&
    item.id.length <= 200 &&
    item.category !== 'credential' &&
    item.category !== 'integration' &&
    !item.secretName &&
    !item.site &&
    !item.fields &&
    !item.skillImport &&
    !item.skillSource &&
    !item.planId &&
    !item.credentials &&
    !item.providers &&
    !item.questions &&
    !item.multiSelect &&
    !item.about?.length &&
    !(item.snoozedUntil && item.snoozedUntil.getTime() > now)
  )
}

/** An example approval in a tool's output is not an event. Only the newest actual request counts. */
export function latestApproval(frames: readonly string[]) {
  for (let i = frames.length - 1; i >= 0; i--) {
    const raw = frames[i]!
    if (!raw.includes('tool-approval-request')) continue
    const frame = parseFrame(raw)
    if (frame?.type === 'tool-approval-request') return frame
  }
}

export function pushDecision(
  run: Pick<NotifiableRun, 'frames'>,
  conversation: PushConversation | null,
  now: number,
): PushDecision | undefined {
  const frame = latestApproval(run.frames)
  if (frame) {
    if (typeof frame.approvalId !== 'string' || !frame.approvalId.startsWith('openab:')) return
    const id = frame.approvalId.slice('openab:'.length)
    const askedAt = typeof frame.emittedAt === 'number' ? frame.emittedAt : now
    const deadline = frame.expiresAt ?? askedAt + OPENAB_PERMISSION_DECISION_TIMEOUT_MS
    if (
      !id ||
      id.length > 200 ||
      typeof deadline !== 'number' ||
      !Number.isFinite(deadline) ||
      deadline <= now ||
      deadline > now + 3_600_000
    )
      return
    return { kind: 'permission', id, expiresAt: new Date(deadline).toISOString() }
  }
  const question = conversation?.inputRequests?.findLast((item) => item.status === 'open')
  if (question && simpleQuestion(question, now)) return { kind: 'question', id: question.id }
}

export const pushCategory = (decision?: PushDecision) =>
  decision?.kind === 'permission'
    ? 'NGERTIIN_PERMISSION'
    : decision?.kind === 'question'
      ? 'NGERTIIN_QUESTION'
      : 'REPLY'

/** APNs collapse ids are at most 64 bytes. Both providers replace the same decision. */
export function collapseId(sessionId: string, decision?: Pick<PushDecision, 'id'>) {
  const key = decision ? 'decision:' + decision.id : sessionId
  return /^[\w:.-]{1,64}$/.test(key) ? key : 'push:' + hashToken(key)
}
