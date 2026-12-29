import { t } from '../../i18n'

export const workStatusNames = {
  queued: t('Queued'),
  preparing: t('Preparing'),
  working: t('Working'),
  needs_input: t('Needs input'),
  stopped: t('Stopped'),
  failed: t('Failed'),
  ready: t('Ready for review'),
  done: t('Done'),
  idle: t('Idle'),
  waiting: t('Waiting'),
  blocked: t('Blocked'),
  unknown: t('Status unconfirmed'),
  stopping: t('Stopping…'),
}
export const statusTone: Record<keyof typeof workStatusNames, string> = {
  queued: 'text-tertiary',
  preparing: 'text-link',
  working: 'text-link',
  needs_input: 'text-warning',
  stopped: 'text-tertiary',
  failed: 'text-status-danger',
  ready: 'text-success',
  done: 'text-success',
  idle: 'text-tertiary',
  waiting: 'text-warning',
  blocked: 'text-warning',
  unknown: 'text-tertiary',
  stopping: 'text-secondary',
}
export const reviews = {
  watching: t('Waiting for changes'),
  reviewing: t('Reviewing'),
  paused: t('Review paused'),
  blocked: t('Review needs you'),
  cancelled: t('Review cancelled'),
  taken_over: t('You took over'),
  done: t('Review complete'),
}

export type Work = {
  id: string
  sessionId: string
  originMessageId?: string
  streamId?: string
  canReply?: boolean
  canStop?: boolean
  delivery?: 'posted' | 'failed' | 'pending'
  revisionPending?: boolean
  queuedFollowUps?: number
  reviewId?: string
  sourceId: string
  mode: 'flow' | 'code'
  title: string
  at: string
  status: keyof typeof workStatusNames
  runId?: string
  canAnswer?: boolean
  questionIds?: string[]
  summary?: string
  review?: {
    criteria: string[]
    state: keyof typeof reviews
    version: number
    outcome?: string
    feedback?: string
  }
}

export const active = new Set(['preparing', 'working', 'queued', 'stopping'])
export const needsYou = (row: Work) =>
  row.status === 'needs_input' || row.status === 'blocked' || row.review?.state === 'blocked'

export function rank(row: Work) {
  if (needsYou(row)) return 0

  return active.has(row.status) ? 1 : 2
}

export function workNote(work: Work) {
  if (work.revisionPending) return t('Update queued')
  if (work.delivery === 'failed') return t('Could not post the result')
  if (work.delivery === 'pending') return t('Returning to chat…')
  if (work.queuedFollowUps) return `${t('Queued messages')} · ${String(work.queuedFollowUps)}`

  return null
}
