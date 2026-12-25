import { boundApiKeyAgent, managedAgent } from '../../../lib/providerPresentation.ts'

import type { RuntimeTab } from './sessionRuntimeContext'
import type { useRuntimeMove } from './useRuntimeMove.ts'
import type { RuntimeInstance } from '../../../types/runtime'

function waitingPlan(tab: RuntimeTab, plan: RuntimeInstance | undefined) {
  if (!plan || tab.foreign || plan.apiKeyOf?.connectionId !== tab.providerConnectionId) return

  return { ...plan, id: tab.runtimeId ?? plan.id }
}

function keyedRuntime(
  host: RuntimeInstance | undefined,
  connectionId: string | undefined,
  connection: Parameters<typeof boundApiKeyAgent>[1],
) {
  if (host && connectionId)
    return managedAgent(host, connectionId) ?? boundApiKeyAgent(host, connection)
}

/**
 * The runtime a conversation is bound to, named by its API key when it runs on one. A
 * conversation on the plan keeps `plan` while its private Computer is away: a send brings it back.
 */
export function boundRuntime(
  tab: RuntimeTab,
  runtimeInstances: RuntimeInstance[],
  connections: ReturnType<typeof useRuntimeMove>['connections'],
  checking: boolean,
  plan?: RuntimeInstance,
) {
  const connectionId = tab.providerConnectionId
  const host = runtimeInstances.find((instance) => instance.id === tab.runtimeId)
  const connection = connections?.find((key) => key.connectionId === connectionId)
  const keyed = keyedRuntime(host, connectionId, connection)
  const waiting = keyed ? undefined : waitingPlan(tab, plan)
  const missing: 'checking' | 'unavailable' = checking ? 'checking' : 'unavailable'
  const current = keyed ?? waiting ?? host

  return {
    host,
    connection,
    current,
    keyState: connectionId && host && current === host ? missing : undefined,
    blocked: host?.chat?.keys.find((key) => key.connectionId === connectionId)?.blocked,
  }
}
