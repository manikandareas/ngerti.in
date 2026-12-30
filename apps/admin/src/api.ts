export type {
  Access,
  ActionInput,
  ActionResult,
  AllocationIssue,
  CaseRow,
  CleanupState,
  Command,
  Computer,
  ComputerInterval,
  ComputerLease,
  Controls,
  Dashboard,
  Detail,
  DirectoryRow,
  Freshness,
  IntervalSettlement,
  ObservedState,
  PendingConfirmation,
  PendingKind,
  Posting,
  Query,
  RetentionState,
  Service,
  StateAlignment,
  Unit,
  WaitlistFunnel,
  WaitlistRow,
} from '../../server/src/lib/cloud-admin/contract'

const messages: Record<string, string> = {
  budget_exhausted: 'Review the budget and grant dates in Billing before continuing.',
  owner_session_required: 'Your session has ended. Sign in again.',
  owner_unavailable: 'Owner access is unavailable. Check private setup.',
  verification_failed: 'Check your credentials and use a fresh authenticator code.',
  invalid_request: 'Check the required fields and try again.',
  controls_unavailable: 'The service is unavailable. Check the connection before retrying.',
  try_later: 'Too many attempts. Wait a few minutes before trying again.',
  runtime_changed: 'The record changed. Refresh and review the new values.',
  idempotency_conflict: 'This request changed. Refresh and start a new review.',
  self_adjustment: 'Changes to your own allowance require another reviewer.',
  review_required: 'This exceeds the solo limit. Independent review is unavailable.',
  invalid_grant: 'Add AI credits, Computer time or enable Unlimited for at least one service.',
  allowance_limited: 'Review custom limits and Unlimited settings before changing this allowance.',
  already_corrected: 'This debit already has a correction.',
  period_conflict: 'This team already has a funded period.',
  reconciliation_required: 'Verify outstanding usage, supplier state and stop confirmations first.',
  service_disabled: 'Deployment configuration has disabled this service.',
  workspace_suspended: 'New Cloud work is paused.',
  not_found: 'No matching record in this scope.',
  billing_authority_conflict: 'Review the current billing authority first.',
}
export class RequestError extends Error {
  constructor(public code: string) {
    super(messages[code] ?? 'The request could not be completed.')
  }
}
export async function request<T>(route: string, body: unknown = {}, key?: string): Promise<T> {
  const response = await fetch('/api/' + route, {
    method: 'POST',
    credentials: 'same-origin',
    mode: 'same-origin',
    // WebKit can send a null Origin for a POST under the page's no-referrer policy.
    referrerPolicy: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', ...(key ? { 'Idempotency-Key': key } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => {
    throw new RequestError('controls_unavailable')
  })
  const data = await response.json().catch(() => {
    throw new RequestError('controls_unavailable')
  })
  if (!response.ok) {
    const code = data && typeof data === 'object' && 'code' in data ? data.code : undefined
    throw new RequestError(typeof code === 'string' ? code : 'controls_unavailable')
  }
  return data as T
}
export const explain = (e: unknown) =>
  e instanceof RequestError ? e.message : 'Check your connection and try again.'
export const expired = (e: unknown) =>
  e instanceof RequestError && ['owner_session_required', 'owner_unavailable'].includes(e.code)
