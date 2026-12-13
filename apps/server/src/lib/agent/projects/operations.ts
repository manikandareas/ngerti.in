import { createHash } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { quoteProjectArgument, runProjectCommand } from './host'
import { backgroundReceipt, backgroundReceiptCommand } from './background-operation'
import type { BackgroundReceipt } from './background-operation'

import type { ProjectComputer, ProjectScope } from './host'

export type OperationStatus = 'pending' | 'unknown' | 'succeeded' | 'failed'
type ProjectOperation = ProjectScope & {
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
const operations = () => db().collection<ProjectOperation>('agent_project_operations')
const digest = (value: string) => createHash('sha256').update(value).digest('hex')

/** The host retains a receipt even if the HTTP connection or backend disappears.
 * A claim directory without a receipt is deliberately not replayed. */
export function receiptCommand(id: string, command: string, canCreate: boolean) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid operation receipt')

  return `umask 077
receipt="$HOME/.ngertiin/project-receipts/${id}"
mkdir -p -- "$HOME/.ngertiin/project-receipts" || exit 76
if ${canCreate ? 'mkdir -- "$receipt" 2>/dev/null' : 'false'}; then
  ( sh -c ${quoteProjectArgument(command)} ) >"$receipt/output" 2>"$receipt/error"
  code=$?
  printf '%s\\n' "$code" >"$receipt/status.tmp" && mv -- "$receipt/status.tmp" "$receipt/status" || exit 76
fi
[ -f "$receipt/status" ] || exit 75
printf 'NGERTIIN_RECEIPT:%s\\n' "$(cat "$receipt/status")"
cat "$receipt/output"`
}

async function claimProjectOperation(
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

export async function runProjectOperation(
  scope: ProjectScope,
  computer: ProjectComputer,
  operationId: string,
  kind: string,
  fingerprint: string,
  command: string,
  dispatch = runProjectCommand,
) {
  const { id, filter, claimed } = await claimProjectOperation(
    scope,
    computer,
    operationId,
    kind,
    fingerprint,
  )
  let result: Awaited<ReturnType<typeof runProjectCommand>>

  try {
    result = await dispatch(scope, computer, receiptCommand(id, command, claimed))
  } catch (error) {
    await operations().updateOne(
      { ...filter, status: { $in: ['pending', 'unknown'] } },
      { $set: { status: 'unknown', updatedAt: new Date() } },
    )
    throw error
  }
  const receipt = /^NGERTIIN_RECEIPT:(\d+)\n/.exec(result.stdout)

  if (result.exitCode !== 0 || !receipt) {
    await operations().updateOne(
      { ...filter, status: { $in: ['pending', 'unknown'] } },
      { $set: { status: 'unknown', updatedAt: new Date() } },
    )
    throw new AppError(
      409,
      'project_operation_unknown',
      'The computer has not confirmed this operation. Retry with the same operation ID to check its receipt.',
      { operationId },
    )
  }
  const exitCode = Number(receipt[1])

  await operations().updateOne(
    { ...filter, status: 'unknown' },
    {
      $set: { status: exitCode === 0 ? 'succeeded' : 'failed', exitCode, updatedAt: new Date() },
    },
  )
  if (exitCode !== 0)
    throw new AppError(
      409,
      'project_operation_failed',
      'The operation did not finish. Check the destination on the computer before retrying.',
      {
        operationId,
        exitCode,
        ...(kind === 'project_action'
          ? { output: result.stdout.slice(receipt[0].length, receipt[0].length + 16_000) }
          : {}),
      },
    )

  return { output: result.stdout.slice(receipt[0].length), id }
}

async function observeBackground(
  scope: ProjectScope,
  row: ProjectOperation,
  input?: { kind: string; command: string },
  dispatch = runProjectCommand,
): Promise<BackgroundReceipt> {
  let receipt: BackgroundReceipt = { state: 'unknown' }

  try {
    const result = await dispatch(
      scope,
      row.computer,
      backgroundReceiptCommand(row._id, input, Boolean(row.cancelRequestedAt)),
    )

    if (result.exitCode === 0) receipt = backgroundReceipt.parse(JSON.parse(result.stdout))
  } catch {
    // A transport failure is not cancellation or completion evidence.
  }
  const filter = { _id: row._id, ...scope, status: 'unknown' as const }

  if ('exitCode' in receipt) {
    await operations().updateOne(filter, {
      $set: {
        status: receipt.state === 'succeeded' ? 'succeeded' : 'failed',
        exitCode: receipt.exitCode,
        cancelled: receipt.state === 'cancelled',
        updatedAt: new Date(),
      },
      $unset: { hostState: '' },
    })
  } else {
    await operations().updateOne(filter, {
      $set: {
        hostState: receipt.state,
        updatedAt: new Date(),
        ...(receipt.state === 'unknown'
          ? {}
          : {
              progress: {
                ...(receipt.phase ? { phase: receipt.phase } : {}),
                ...(receipt.percent !== undefined ? { percent: receipt.percent } : {}),
                elapsedMs: Math.max(0, receipt.heartbeat - receipt.startedAt),
              },
            }),
      },
    })
  }

  return receipt
}

/** One detached effect; bounded observation can return while it is still running. */
export async function runBackgroundProjectOperation(
  scope: ProjectScope,
  computer: ProjectComputer,
  operationId: string,
  kind: 'clone' | 'project_setup' | 'file_import',
  fingerprint: string,
  command: string,
  options: {
    waitMs?: number
    assertContinue?: () => Promise<void>
    dispatch?: typeof runProjectCommand
  } = {},
) {
  await options.assertContinue?.()
  const { id, filter, claimed } = await claimProjectOperation(
    scope,
    computer,
    operationId,
    kind,
    fingerprint,
    true,
  )
  const deadline = Date.now() + (options.waitMs ?? 1200)
  let launch = claimed ? { kind, command } : undefined
  let receipt: BackgroundReceipt

  for (;;) {
    try {
      if (!launch) await options.assertContinue?.()
    } catch (error) {
      if (error instanceof AppError && error.code === 'project_preparation_cancelled')
        await cancelBackgroundProjectOperation(scope, operationId, options.dispatch).catch(() => {})
      throw error
    }
    const row = await operations().findOne(filter)

    if (!row)
      throw new AppError(409, 'project_operation_unknown', 'The operation receipt is unavailable.')
    // A previously confirmed result still requires its host receipt, as with synchronous effects.
    receipt = await observeBackground(scope, row, launch, options.dispatch)
    launch = undefined
    if ('exitCode' in receipt) {
      if (receipt.state === 'succeeded') return { id, output: receipt.output ?? '' }
      throw new AppError(
        409,
        receipt.state === 'cancelled' ? 'project_operation_cancelled' : 'project_operation_failed',
        receipt.state === 'cancelled'
          ? 'The computer confirmed that the operation stopped.'
          : 'The operation did not finish. Check the destination on the computer before retrying.',
        { operationId, exitCode: receipt.exitCode },
      )
    }
    if (Date.now() >= deadline) break
    await Bun.sleep(350)
  }
  if (receipt.state !== 'unknown') return null
  throw new AppError(
    409,
    'project_operation_unknown',
    'The computer has not confirmed this operation. Retry with the same operation ID to check its receipt.',
    { operationId },
  )
}

/** Record stop intent first. Only the private host worker can confirm cancellation. */
export async function cancelBackgroundProjectOperation(
  scope: ProjectScope,
  operationId: string,
  dispatch = runProjectCommand,
) {
  const filter = {
    _id: digest(JSON.stringify([scope.teamId, scope.ownerId, operationId])),
    ...scope,
  }
  const row = await operations().findOne(filter)

  if (!row) throw new AppError(404, 'project_operation_missing', 'Operation not found.')
  if (!row.background)
    throw new AppError(
      409,
      'project_operation_not_cancellable',
      'This operation does not have a background worker.',
    )
  if (row.status === 'unknown' || row.status === 'pending') {
    const requested = await operations().findOneAndUpdate(
      { ...filter, status: { $in: ['unknown', 'pending'] } },
      { $set: { cancelRequestedAt: new Date(), updatedAt: new Date() } },
      { returnDocument: 'after' },
    )

    if (requested) await observeBackground(scope, requested, undefined, dispatch)
  }

  return operationStatus(scope, operationId)
}

export async function operationStatus(scope: ProjectScope, operationId: string) {
  const row = await operations().findOne({
    _id: digest(JSON.stringify([scope.teamId, scope.ownerId, operationId])),
    ...scope,
  })

  if (!row) throw new AppError(404, 'project_operation_missing', 'Operation not found.')

  return {
    operationId,
    status: row.status,
    kind: row.kind,
    exitCode: row.exitCode,
    background: row.background,
    hostState: row.hostState,
    progress: row.progress,
    cancelRequestedAt: row.cancelRequestedAt,
    cancelled: row.cancelled,
    updatedAt: row.updatedAt,
  }
}

/** Receipt-only reconciliation: no command is sent for execution, even if the receipt vanished. */
export async function reconcileProjectOperation(scope: ProjectScope, operationId: string) {
  const filter = {
    _id: digest(JSON.stringify([scope.teamId, scope.ownerId, operationId])),
    ...scope,
  }
  const row = await operations().findOne(filter)

  if (!row) throw new AppError(404, 'project_operation_missing', 'Operation not found.')
  if (row.status === 'unknown' && row.background) await observeBackground(scope, row)
  else if (row.status === 'unknown') {
    const result = await runProjectCommand(scope, row.computer, receiptCommand(row._id, '', false))
    const receipt = /^NGERTIIN_RECEIPT:(\d+)\n/.exec(result.stdout)

    if (result.exitCode === 0 && receipt) {
      await operations().updateOne(
        { ...filter, status: 'unknown' },
        {
          $set: {
            status: Number(receipt[1]) === 0 ? 'succeeded' : 'failed',
            exitCode: Number(receipt[1]),
            updatedAt: new Date(),
          },
        },
      )
    }
  }

  return operationStatus(scope, operationId)
}
