export type CloudOperation = {
  id: string
  state:
    | 'accepted'
    | 'preparing'
    | 'connecting'
    | 'queued'
    | 'running'
    | 'completed'
    | 'cancel_requested'
    | 'canceled'
    | 'failed'
    | 'reconciling'
  source: 'manual' | 'chat' | 'task' | 'routine'
  /** The channel for a chat, the session for a Task. */
  sessionId: string | null
  ref: string
  createdAt: string
  deadline: string
  notify: boolean
  reason: string | null
  canCancel: boolean
}

export const operationLive = ({ state }: Pick<CloudOperation, 'state'>) =>
  state !== 'completed' && state !== 'canceled' && state !== 'failed'

const TRANSITIONS = new Set(['provisioning', 'pausing', 'unknown', 'cleanup_pending'])

/** The server is still moving an operation or the Computer, so the summary changes soon. */
export const cloudChanging = (summary?: {
  operations?: CloudOperation[]
  computer: { state: string } | null
}) =>
  TRANSITIONS.has(summary?.computer?.state ?? '') || (summary?.operations ?? []).some(operationLive)

/** An explicit deletion ends retention at once, then waits for the worker's proof. */
export function deletionPending({
  computer,
  asOf,
}: {
  computer: { state: string; retentionUntil: string | null } | null
  asOf: string
}) {
  if (!computer) return false

  return (
    computer.state === 'cleanup_pending' ||
    Boolean(computer.retentionUntil && Date.parse(computer.retentionUntil) <= Date.parse(asOf))
  )
}
