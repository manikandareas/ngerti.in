import { supportedPiModels } from '../agent/providers/pi-models.ts'
import { usesApiKeyBilling } from '../agent/providers/types.ts'

import type { RuntimeInstance } from './runtime-instances'
import type { ProviderConnection } from '@/lib/agent/providers/types'

type Source = { connection: ProviderConnection; canUse: boolean }
type Context = 'private' | 'workspace'

function managedPlacement(instance: RuntimeInstance, connection: ProviderConnection) {
  return (
    instance.kind === 'local' &&
    instance.provider === 'pi' &&
    instance.local?.privateComputer &&
    instance.local.ownerUserId === connection.ownerId &&
    connection.managed?.runtimeId === instance.id
  )
}

function sourceAccess(instance: RuntimeInstance, { connection, canUse }: Source) {
  if (!canUse || connection.archivedAt || connection.status === 'revoked') return 'access_denied'
  if (connection.managed && !managedPlacement(instance, connection))
    return 'private_computer_required'
  if (connection.status !== 'ready' || (!connection.encryptedSecret && !connection.managed))
    return 'key_unavailable'
  if (connection.scope === 'personal' && !instance.local?.privateComputer)
    return 'private_computer_required'
}

function selectedModels(instance: RuntimeInstance, connection: ProviderConnection) {
  const allowed = connection.limits?.allowedModels

  if (!usesApiKeyBilling(connection.billingMode)) return 'unsupported'
  if (connection.provider === 'muse-code') {
    if (instance.provider !== 'muse-code' || instance.kind !== 'local') return 'unsupported'
    if (
      allowed?.length &&
      !allowed.some((model) => model !== 'default' && !model.endsWith('-contributor'))
    )
      return 'models_required'

    return
  }
  if (instance.provider !== 'pi') return 'unsupported'
  if (connection.provider === 'custom-openai' && !allowed?.length) return 'models_required'
}

function catalogBlock(instance: RuntimeInstance, connection: ProviderConnection) {
  if (connection.provider === 'muse-code' || connection.provider === 'custom-openai') return
  const { proxyModels, local } = instance
  const allowed = connection.limits?.allowedModels

  if (proxyModels?.length === 0) return 'catalog_unavailable'
  if (proxyModels && !supportedPiModels(connection.provider, allowed, proxyModels).length)
    return 'model_unavailable'
  if (local?.box?.provider === 'docker' && !proxyModels && allowed?.length)
    return 'catalog_unavailable'
}

function signInBlock({ provider, kind, local }: RuntimeInstance, now: number) {
  if (provider === 'muse-code' || (provider === 'pi' && kind !== 'local')) return 'key_required'
  if (local && !local.privateComputer) return 'private_computer_required'
  if (
    local &&
    (local.signedIn !== true ||
      (local.credentialExpiresAt && Date.parse(local.credentialExpiresAt) <= now))
  )
    return 'sign_in_required'
}

function requiresPlan(instance: RuntimeInstance, source?: Source) {
  return instance.local?.managedComputer && !source?.connection.managed
}

function unavailableRuntime(instance: RuntimeInstance) {
  if (instance.notReady) return true

  return instance.kind === 'local' && !instance.local?.online
}

/** Catalog metadata only. Never probe a CLI, acquire a lease or wake a machine here. */
export function chatBlock(
  instance: RuntimeInstance,
  context: Context,
  source?: Source,
  now = Date.now(),
) {
  if (requiresPlan(instance, source)) return 'private_computer_required'
  if (instance.deletion || instance.status !== 'active') return 'disabled'
  if (context === 'private' && !instance.local?.privateComputer) return 'private_computer_required'
  if (source) {
    const reason = sourceAccess(instance, source) ?? selectedModels(instance, source.connection)

    if (reason) return reason
  }
  if (unavailableRuntime(instance)) return 'offline'

  return source ? catalogBlock(instance, source.connection) : signInBlock(instance, now)
}

export function chatEligibility(instance: RuntimeInstance, sources: Source[]) {
  const blocked = chatBlock(instance, 'workspace')
  const privateComputer = instance.local?.privateComputer === true
  const keys = sources.flatMap((source) => {
    const { connection } = source

    if ((connection.provider === 'muse-code' ? 'muse-code' : 'pi') !== instance.provider) return []
    if (instance.local?.managedComputer && !connection.managed) return []
    if (connection.managed && !managedPlacement(instance, connection)) return []
    const reason = chatBlock(instance, 'workspace', source)

    return [
      {
        connectionId: connection.connectionId,
        scope: connection.scope,
        label: connection.label,
        ...(connection.managed ? { managed: true } : {}),
        revision: connection.updatedAt.toISOString(),
        ...(reason ? { blocked: reason } : {}),
      },
    ]
  })

  return { privateComputer, blocked, keys }
}
