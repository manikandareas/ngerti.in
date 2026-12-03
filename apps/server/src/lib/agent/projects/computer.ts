import { AppError } from '@/lib/errors'

import { parseLocalRuntimeId } from '../devices/local-runtime/address'

import type { ProjectComputer } from './host'
import type { AgentConversation } from '../db/shared'

export function runtimeMatchesProjectComputer(
  runtimeId: string | undefined,
  computer: ProjectComputer,
) {
  const runtime = runtimeId ? parseLocalRuntimeId(runtimeId) : undefined
  return runtime?.userId === computer.ownerId && runtime.deviceId === computer.deviceId
}

export function assertProjectRuntime(
  workspace: AgentConversation['workspace'],
  runtimeId: string | undefined,
) {
  if (workspace?.computer && !runtimeMatchesProjectComputer(runtimeId, workspace.computer))
    throw new AppError(409, 'project_computer_mismatch', 'Choose an agent on the project computer.')
}
