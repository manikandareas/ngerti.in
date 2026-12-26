import { operationLive } from '../../api/cloud-operation.ts'
import { t } from '../../i18n/index.ts'

import type { CloudOperation } from '../../api/cloud-operation'

const settingUp = ({ state }: CloudOperation) =>
  state === 'accepted' || state === 'preparing' || state === 'connecting'

/** What this conversation is waiting for, or how its latest request ended. */
export function sessionOperations(
  operations: CloudOperation[] | undefined,
  { chatId, taskId }: { chatId?: string; taskId?: string },
) {
  const own = (operations ?? [])
    .filter(({ source, sessionId }) => {
      if (!sessionId) return false

      return (
        (source === 'chat' && sessionId === chatId) || (source === 'task' && sessionId === taskId)
      )
    })
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
  const live = own.filter(operationLive)

  return live.length ? live : own.slice(-1).filter(({ state }) => state !== 'completed')
}

/** By the server's clock on both sides; the summary refreshes while an operation is live. */
export const takingLong = (operation: CloudOperation, asOf: string) =>
  (settingUp(operation) || operation.state === 'queued') &&
  Date.parse(asOf) - Date.parse(operation.createdAt) >= 30_000

/** When setup gives up, while that is still ahead. */
export const setupDeadline = (operation: CloudOperation, asOf: string) =>
  settingUp(operation) && Date.parse(operation.deadline) > Date.parse(asOf)
    ? operation.deadline
    : undefined

export const operationLabel = ({ state }: CloudOperation) =>
  ({
    accepted: t('Request received. Your private Computer is next.'),
    preparing: t('Preparing your private Computer.'),
    connecting: t('Connecting to your private Computer.'),
    queued: t('Another task is using this Computer. Your request is in the queue.'),
    running: t('Running on your private Computer.'),
    completed: t('Completed'),
    cancel_requested: t('Stopping. Waiting for confirmation.'),
    canceled: t('This request was canceled.'),
    failed: t('This request could not finish.'),
    reconciling: t('Checking what finished. Wait for the result before trying again.'),
  })[state]

/** Codes come from the server; one without its own text never reaches the screen. */
export function operationReason({ state, reason }: CloudOperation, showReference = true) {
  const known: Record<string, string> = {
    ai_consent_required: t('Review AI processing in Plan & usage before trying again.'),
    managed_ai_exhausted: t('AI credits ran out.'),
    computer_quota_reached: t('Computer time ran out.'),
    usage_pending: t('Earlier usage is still being confirmed.'),
    billing_action_required: t('This allowance needs attention. Contact your administrator.'),
    workspace_suspended: t('Cloud work is paused. Contact your workspace administrator.'),
    cloud_capacity_unavailable: t('No Computer is available right now. Try again later.'),
    chief_changed: t('The Bot’s settings changed. Review them before trying again.'),
    runtime_changed: t('The selected account or Computer changed. Review it before trying again.'),
  }

  if (reason && Object.hasOwn(known, reason)) return known[reason]
  if (state === 'failed' && showReference)
    return t('Check what finished before trying again. If this continues, share the reference.')
}
