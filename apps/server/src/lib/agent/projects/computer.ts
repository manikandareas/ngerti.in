import { AppError } from '@/lib/errors'

import { parseLocalRuntimeId } from '../devices/local-runtime/address'

import type { ProjectComputer } from './host'
import type { AgentConversation } from '../db/shared'

export type RuntimeComputerRef =
  | string
  | {
      ownerId?: string
      userId?: string
      deviceId?: string
      ref?: { ownerId?: string; deviceId?: string }
      local?: { ownerUserId?: string; deviceId?: string }
    }

export function runtimeMatchesProjectComputer(
  runtime: RuntimeComputerRef | undefined,
  computer: ProjectComputer,
): boolean {
  if (!runtime) return false
  if (typeof runtime === 'string') {
    const parsed = parseLocalRuntimeId(runtime)

    return parsed?.userId === computer.ownerId && parsed.deviceId === computer.deviceId
  }
  const ownerId = runtime.ref?.ownerId ?? runtime.local?.ownerUserId ?? runtime.ownerId ?? runtime.userId
  const deviceId = runtime.ref?.deviceId ?? runtime.local?.deviceId ?? runtime.deviceId

  return ownerId === computer.ownerId && deviceId === computer.deviceId
}

export function assertProjectRuntime(
  workspace: AgentConversation['workspace'],
  runtime: RuntimeComputerRef | undefined,
) {
  if (workspace?.computer && !runtimeMatchesProjectComputer(runtime, workspace.computer))
    throw new AppError(409, 'project_computer_mismatch', 'Choose an agent on the project computer.')
}
