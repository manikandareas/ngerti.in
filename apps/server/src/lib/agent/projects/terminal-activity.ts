import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { requireProjectWorkspace } from './workspaces'
import { checkoutKey, hasCheckoutMutationLease } from './checkout-leases'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'

type TerminalActivity = ProjectScope & {
  _id: string
  checkout: TaskCheckout
  checkoutKey: string
  state: 'open' | 'unknown' | 'detached'
  binding?: string
  shell?: string
  actionId?: string
  reader?: string
  createdAt: Date
}
const terminals = () => db().collection<TerminalActivity>('agent_project_terminals')

export async function recordProjectTerminal(
  scope: ProjectScope,
  checkout: TaskCheckout,
  terminalId: string,
  session?: Pick<TerminalActivity, 'binding' | 'shell' | 'actionId' | 'reader'>,
) {
  await terminals().insertOne({
    _id: terminalId,
    ...scope,
    checkout,
    ...session,
    checkoutKey: checkoutKey(checkout),
    state: 'open',
    createdAt: new Date(),
  })
  try {
    if (
      checkout.projectId &&
      checkout.workspaceId &&
      (await requireProjectWorkspace(scope, checkout.projectId, checkout.workspaceId)).retention
    )
      throw new AppError(
        409,
        'project_workspace_retained',
        'Recreate the retained workspace before opening a terminal.',
      )
    if (await hasCheckoutMutationLease(checkout))
      throw new AppError(
        409,
        'project_checkout_busy',
        'A workspace operation is using this checkout.',
      )
  } catch (error) {
    await terminals().deleteOne({ _id: terminalId })
    throw error
  }
}
function terminalScope(scope: ProjectScope, checkout: TaskCheckout) {
  return {
    ...scope,
    'checkout.sessionId': checkout.sessionId,
    'checkout.runtimeId': checkout.runtimeId,
    'checkout.workspaceId': checkout.workspaceId,
    'checkout.projectId': checkout.projectId,
    'checkout.computer.ownerId': checkout.computer.ownerId,
    'checkout.computer.deviceId': checkout.computer.deviceId,
    binding: { $exists: true },
  }
}
export async function listProjectTerminals(scope: ProjectScope, sessionId: string) {
  const { runtimeTerminalTarget } = await import('../../claude-code-preview/runtime-terminal')
  const { checkout } = await runtimeTerminalTarget(scope.teamId, scope.ownerId, sessionId, {
    projectOnly: true,
  })
  const rows = await terminals()
    .find(terminalScope(scope, checkout!))
    .sort({ createdAt: 1 })
    .limit(32)
    .toArray()

  return rows.map((row) => ({
    id: row._id,
    state: row.state,
    actionId: row.actionId,
    repository: row.checkout.selectedRepository,
    shell: row.shell,
    createdAt: row.createdAt,
  }))
}
export async function terminalBinding(scope: ProjectScope, checkout: TaskCheckout, id: string) {
  const row = await terminals().findOne({
    ...terminalScope(scope, checkout),
    _id: id,
    'checkout.path': checkout.path,
  })

  if (!row?.binding)
    throw new AppError(404, 'terminal_missing', 'This terminal is no longer available here.')

  return row.binding
}
export async function attachTerminalReader(id: string, reader: string) {
  await terminals().updateOne({ _id: id }, { $set: { reader, state: 'open' } })
}
export async function detachTerminalReader(id: string, reader: string) {
  await terminals().updateOne(
    { _id: id, reader },
    { $set: { state: 'detached' }, $unset: { reader: '' } },
  )
}
export async function finishProjectTerminal(terminalId: string, confirmed: boolean) {
  if (confirmed) await terminals().deleteOne({ _id: terminalId })
  else await terminals().updateOne({ _id: terminalId }, { $set: { state: 'unknown' } })
}
export async function assertNoProjectTerminals(checkout: TaskCheckout) {
  const root = checkout.repositoryRoot ?? checkout.path
  const rows = await terminals()
    .find({
      'checkout.computer.ownerId': checkout.computer.ownerId,
      'checkout.computer.deviceId': checkout.computer.deviceId,
    })
    .toArray()

  if (
    rows.some((row) => {
      const path = row.checkout.repositoryRoot ?? row.checkout.path

      return (
        path === root ||
        path.startsWith(root === '/' ? '/' : root + '/') ||
        root.startsWith(path === '/' ? '/' : path + '/')
      )
    })
  )
    throw new AppError(
      409,
      'project_terminal_active',
      'Close terminals in this checkout and confirm their exit before changing it.',
    )
}
