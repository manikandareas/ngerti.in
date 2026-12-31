import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'

import { api } from '../../api'
import { useCloud } from '../../api/cloud'
import { useAccountLabelledInstances } from '../../hooks/useAccountLabelledInstances'
import { useRuntimeInstances } from '../../hooks/useRuntimeInstances'
import { useRuntimeQuotas } from '../../hooks/useRuntimeQuotas'
import { queryKeys } from '../../lib/query/keys'
import { runtimeTurnActive } from '../../lib/runtimeExecution'
import { useSessionRuntimeControl } from '../agent/panel/conversationRuntimeControl'
import { planAccount } from '../agent/panel/planAccount'

import { listedConversation } from './channelShared'

import type { AgentConversation, ChannelAgent } from '../../api'
import type { RuntimeExecution } from '../../lib/runtimeExecution'
import type { UserInfo } from '../../types'

/** The Bot's actual task, never a new-chat default or the channel's runtime. */
export function useBotRuntimeControl(
  teamId: string,
  botId: string | undefined,
  owned: boolean,
  user: UserInfo,
  runtimeState: RuntimeExecution | undefined,
  refresh: () => void,
  /** What the chat lends its composer: the Bot's settings to open, and the chat's agents. */
  chat?: { manage?: () => void; agents?: ChannelAgent[] },
) {
  const client = useQueryClient()
  const catalog = useRuntimeInstances(botId ? teamId : undefined)
  const instances = useAccountLabelledInstances(catalog.instances)
  const quotas = useRuntimeQuotas(botId ? teamId : undefined)
  // Starts from the sidebar's row of the Bot, so the selector is there from the first frame.
  const [detail, setDetail] = useState<AgentConversation | null>(
    () => listedConversation(teamId, botId) ?? null,
  )
  const [movingTo, setMovingTo] = useState<string>()

  // Discard the pre-setup row so it cannot flash when the same Bot becomes ready.
  if (!botId && detail) setDetail(null)

  useEffect(() => {
    if (!botId || !owned) return
    let alive = true
    const load = () =>
      void api
        .agentGetConversation(botId, teamId, { tail: 1, messages: 'omit', runtimeState: 'omit' })
        .then((next) => {
          if (alive) setDetail(next)
        })
        .catch((error: unknown) => console.warn('[bot-chat] could not load runtime', error))

    load()
    window.addEventListener('ngertiin:conversation-runtime-moved', load)

    return () => {
      alive = false
      window.removeEventListener('ngertiin:conversation-runtime-moved', load)
    }
  }, [teamId, botId, owned])

  const current = owned && detail?.sessionId === botId ? detail : null

  const { data: cloud } = useCloud(current?.providerConnectionId ? teamId : undefined)
  const plan = useMemo(() => {
    if (!current?.runtimeId || cloud?.computer?.runtimeId !== current.runtimeId) return

    return planAccount(cloud)
  }, [cloud, current?.runtimeId])

  const control = useSessionRuntimeControl({
    teamId,
    plan,
    currentUser: user,
    isTeamAdmin: false,
    runtimeInstances: instances,
    runtimeInstancesLoading: catalog.loading,
    runtimeInstancesError: catalog.error,
    runtimeQuotas: quotas,
    onOpenAgentSettings: chat?.manage,
    activeTab: current
      ? {
          id: current.sessionId,
          sessionId: current.sessionId,
          agentRuntime: current.agentRuntime,
          runtimeId: current.runtimeId,
          providerConnectionId: current.providerConnectionId,
          runtimeLabel: current.runtimeLabel,
          movingTo,
          readOnly: current.readOnly,
          foreign: false,
          streaming: runtimeTurnActive(runtimeState),
        }
      : null,
    update: (patch) => {
      setMovingTo(patch.movingTo)
      setDetail((previous) =>
        previous && previous.sessionId === botId ? { ...previous, ...patch } : previous,
      )
    },
    refreshHistory: async () => {
      refresh()
      await client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
    },
  })

  return { control, managedOffer: current?.managedOffer }
}
