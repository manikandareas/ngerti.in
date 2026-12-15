import { createHash } from 'node:crypto'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { quoteProjectArgument } from './host'
import type { ProjectComputer, ProjectScope } from './host'

export type OperationStatus = 'pending' | 'unknown' | 'succeeded' | 'failed'
export type ProjectOperation = ProjectScope & {
  _id: string
  operationId: string
  kind: string
  computer: ProjectComputer
  fingerprint: string
  status: OperationStatus
  exitCode?: number
  background?: boolean
  hostState?: 'starting' | 'running' | 'cancelling' | 'unknown'
  progress?: { phase?: string; percent?: number; elapsedMs: number }
  cancelRequestedAt?: Date
  cancelled?: boolean
  updatedAt: Date
  createdAt: Date
}
export const operations = () => db().collection<ProjectOperation>('agent_project_operations')
export const digest = (value: string) => createHash('sha256').update(value).digest('hex')

/** The host retains a receipt even if the HTTP connection or backend disappears.
 * A claim directory without a receipt is deliberately not replayed. */
export function receiptCommand(
  id: string,
  command: string,
  canCreate: boolean,
  outputLimit = 900_000,
) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid operation receipt')
  const emit = outputLimit > 0 ? `\nhead -c ${String(Math.floor(outputLimit))} "$receipt/output"` : ''

  return `umask 077
receipt="$HOME/.ngertiin/project-receipts/${id}"
mkdir -p -- "$HOME/.ngertiin/project-receipts" || exit 76
if ${canCreate ? 'mkdir -- "$receipt" 2>/dev/null' : 'false'}; then
  ( sh -c ${quoteProjectArgument(command)} ) >"$receipt/output" 2>"$receipt/error"
  code=$?
  printf '%s\\n' "$code" >"$receipt/status.tmp" && mv -- "$receipt/status.tmp" "$receipt/status" || exit 76
fi
[ -f "$receipt/status" ] || exit 75
printf 'NGERTIIN_RECEIPT:%s\\n' "$(cat "$receipt/status")"${emit}`
}

export async function claimProjectOperation(
  scope: ProjectScope,
  computer: ProjectComputer,
  operationId: string,
  kind: string,
  fingerprint: string,
  background = false,
) {
  const id = digest(JSON.stringify([scope.teamId, scope.ownerId, operationId]))
  const hash = digest(JSON.stringify([kind, computer, fingerprint]))
  const now = new Date()
  const filter = { _id: id, ...scope }
  const operation = await operations().findOneAndUpdate(
    filter,
    {
      $setOnInsert: {
        _id: id,
        ...scope,
        operationId,
        kind,
        computer,
        fingerprint: hash,
        createdAt: now,
        updatedAt: now,
        status: 'pending',
      },
    },
    { upsert: true, returnDocument: 'after' },
  )

  if (!operation || operation.fingerprint !== hash)
    throw new AppError(
      409,
      'project_operation_conflict',
      'This operation already has different parameters.',
    )
  // Claim before dispatch: an unacknowledged command must not be executed again.
  const claim = await operations().updateOne(
    { ...filter, status: 'pending' },
    {
      $set: {
        status: 'unknown',
        updatedAt: new Date(),
        ...(background ? { background: true } : {}),
      },
    },
  )

  return { id, filter, operation, claimed: claim.modifiedCount === 1 }
}
