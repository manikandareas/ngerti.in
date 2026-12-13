import type { ProjectScope } from './host'

import { terminals, terminalScope } from './terminal-store'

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

export {
  recordProjectTerminal,
  terminalBinding,
  attachTerminalReader,
  detachTerminalReader,
  finishProjectTerminal,
  assertNoProjectTerminals,
} from './terminal-store'
