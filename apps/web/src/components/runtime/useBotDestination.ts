import { useState } from 'react'

import { cloudSelection, useCloud } from '../../api/cloud'
import { usable } from '../../lib/agentName'
import { useNewConversationRuntime } from '../agent/panel/useNewConversationRuntime'

/** Import still accepts runtime IDs only. Creation can preserve a named private account. */
export function useBotDestination(teamId: string, allowKeys = false) {
  const {
    newConversationRuntime,
    newConversationAgent,
    newConversationOptions,
    runtimeInstancesLoading,
    runtimeInstancesError: error,
  } = useNewConversationRuntime(teamId)
  const cloud = useCloud(allowKeys ? teamId : undefined)
  const offer = cloud.data && cloudSelection(cloud.data)
  const loading = runtimeInstancesLoading || cloud.isLoading
  const [choice, select] = useState<string>()
  const options = newConversationOptions ?? (newConversationRuntime ? [newConversationRuntime] : [])
  const accounts = options.filter(
    (account) =>
      (!account.apiKeyOf ||
        (allowKeys && account.chat?.privateComputer && !account.apiKeyOf.managed)) &&
      !account.deletion &&
      !account.starting &&
      usable(account),
  )
  const previous = newConversationAgent ?? newConversationRuntime
  const initial =
    accounts.find((item) => item.id === previous?.id)?.id ??
    (!accounts.length || previous?.apiKeyOf?.managed ? offer?.connectionId : undefined)

  // Pin the displayed destination even if the last-used Task account changes.
  if (choice === undefined && initial && !loading && !error) select(initial)
  const selected = accounts.find((account) => account.id === (choice ?? initial))

  const managed = offer && offer.connectionId === (choice ?? initial) ? offer : undefined

  return { accounts, selected, select, loading, error, cloud, offer, managed }
}
