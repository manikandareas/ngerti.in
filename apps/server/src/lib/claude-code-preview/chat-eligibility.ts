import { supportedPiModels } from '../agent/providers/pi-models.ts'
import type { ProviderConnection } from '@/lib/agent/providers/types'
import type { RuntimeInstance } from './runtime-instances'

type Source = { connection: ProviderConnection; canUse: boolean }
type Context = 'private' | 'workspace'

/** Catalog metadata only. Never probe a CLI, acquire a lease or wake a machine here. */
export function chatBlock(
  instance: RuntimeInstance,
  context: Context,
  source?: Source,
  now = Date.now(),
) {
  const { local, provider, kind } = instance

  if (instance.deletion || instance.status !== 'active') return 'disabled'
  const offline = instance.notReady || (kind === 'local' && !local?.online)

  if (context === 'private' && !local?.privateComputer) return 'private_computer_required'
  if (source) {
    const { connection, canUse } = source

    if (!canUse || connection.archivedAt || connection.status === 'revoked') return 'access_denied'
    if (connection.status !== 'ready' || !connection.encryptedSecret) return 'key_unavailable'
    if (connection.scope === 'personal' && !local?.privateComputer)
      return 'private_computer_required'
    if (
      connection.billingMode !== 'api_key' ||
      (connection.provider === 'muse-code'
        ? provider !== 'muse-code' || kind !== 'local'
        : provider !== 'pi')
    )
      return 'unsupported'
    if (connection.provider === 'custom-openai' && !connection.limits?.allowedModels?.length)
      return 'models_required'
    if (
      connection.provider === 'muse-code' &&
      connection.limits?.allowedModels?.length &&
      !connection.limits.allowedModels.some(
        (model) => model !== 'default' && !model.endsWith('-contributor'),
      )
    )
      return 'models_required'

    if (offline) return 'offline'
    if (connection.provider !== 'muse-code' && connection.provider !== 'custom-openai') {
      if (instance.proxyModels?.length === 0) return 'catalog_unavailable'
      if (
        instance.proxyModels &&
        !supportedPiModels(connection.provider, connection.limits?.allowedModels, instance.proxyModels)
          .length
      )
        return 'model_unavailable'
      if (
        local?.box?.provider === 'docker' &&
        !instance.proxyModels &&
        connection.limits?.allowedModels?.length
      )
        return 'catalog_unavailable'
    }

    return undefined
  }
  if (offline) return 'offline'
  if (provider === 'muse-code' || (provider === 'pi' && kind !== 'local')) return 'key_required'
  if (local && !local.privateComputer) return 'private_computer_required'
  if (
    local &&
    (local.signedIn !== true ||
      (local.credentialExpiresAt && Date.parse(local.credentialExpiresAt) <= now))
  )
    return 'sign_in_required'
}

export function chatEligibility(instance: RuntimeInstance, sources: Source[]) {
  const blocked = chatBlock(instance, 'workspace')
  const privateComputer = instance.local?.privateComputer === true
  const keys = sources.flatMap((source) => {
    const { connection } = source

    if ((connection.provider === 'muse-code' ? 'muse-code' : 'pi') !== instance.provider) return []
    const reason = chatBlock(instance, 'workspace', source)

    return [
      {
        connectionId: connection.connectionId,
        scope: connection.scope,
        label: connection.label,
        revision: connection.updatedAt.toISOString(),
        ...(reason ? { blocked: reason } : {}),
      },
    ]
  })

  return { privateComputer, blocked, keys }
}
