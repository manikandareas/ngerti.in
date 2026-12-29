import {
  assertHarnessCanUseConnection,
  requireHarnessConnection,
  requireProviderAccess,
} from '@/lib/agent/providers'
import { chatBlock } from '@/lib/claude-code-preview/chat-eligibility'
import {
  requireRuntimeInstance,
  withRuntimeReadiness,
} from '@/lib/claude-code-preview/runtime-catalog'
import { AppError } from '@/lib/errors'
import { isManagedConnection } from '@/lib/managed-ai/catalog'

import type { Audience } from '@/lib/agent/chief-store'

export async function resolveBotAccount(
  scope: Audience,
  runtimeId: string,
  providerConnectionId: string | undefined,
) {
  if (providerConnectionId && isManagedConnection(providerConnectionId))
    throw new AppError(400, 'managed_turn_required', 'Choose an eligible account for this Bot.')

  const [instance] = await withRuntimeReadiness(scope.teamId, [
    await requireRuntimeInstance(scope.teamId, runtimeId, scope.ownerId),
  ])

  if (!instance) throw new AppError(409, 'runtime_offline', 'Choose an available private runtime.')
  requireHarnessConnection(instance.provider, providerConnectionId)
  const source = providerConnectionId
    ? await requireProviderAccess(scope.ownerId, scope.teamId, providerConnectionId, 'use')
    : undefined

  if (source) assertHarnessCanUseConnection(source.connection, instance.provider)
  const reason = chatBlock(instance, 'private', source && { ...source, canUse: true })

  if (reason) throw new AppError(409, reason, 'Choose an available account on a private computer.')

  return {
    runtimeId: instance.id,
    runtimeLabel: instance.label,
    agentRuntime: instance.provider,
    ...(providerConnectionId ? { providerConnectionId } : {}),
  }
}
