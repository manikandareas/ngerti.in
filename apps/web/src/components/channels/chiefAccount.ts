import type { CloudSelection } from '../../api/cloud'
import type { ProactiveSettings } from '../../api/proactive'
import type { RuntimeInstance } from '../../types/runtime'

/** The account to start on, when one is unambiguous; undefined leaves the choice open. */
export function suggestedAccount({
  options,
  offer,
  managedOffer,
  saved,
}: {
  options: readonly RuntimeInstance[]
  /** Ngertiin AI, when the workspace offers it. */
  offer?: Pick<CloudSelection, 'connectionId'>
  /** The Ngertiin AI offer the Bot was set up with. */
  managedOffer?: Pick<CloudSelection, 'connectionId'>
  /** The account last used for a new chat. */
  saved?: string
}): string | undefined {
  if (offer)
    return managedOffer?.connectionId === offer.connectionId ? offer.connectionId : undefined
  // A workspace chat may use this same grant on the organization's computer.
  // Only suggest it on a private computer when there is one unambiguous match.
  const only = options.length === 1 ? options[0] : undefined
  const sameKey = only?.apiKeyOf && saved?.endsWith(`#key:${only.apiKeyOf.connectionId}`)
  const suggested = !saved || sameKey ? only : options.find((option) => option.id === saved)

  return suggested?.id
}

/** The account in use: the one the Bot is bound to, or before that the one selected. */
export function activeAccount(
  options: readonly RuntimeInstance[],
  settings: Pick<ProactiveSettings, 'setupRuntimeId' | 'setupConnectionId'>,
  selection?: string,
) {
  const bound = settings.setupRuntimeId

  if (!bound) return options.find((option) => option.id === selection)

  return options.find(
    (option) =>
      (option.apiKeyOf?.runtimeId ?? option.id) === bound &&
      option.apiKeyOf?.connectionId === settings.setupConnectionId,
  )
}
