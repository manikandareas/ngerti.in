import { useMemo } from 'react'

import { useScopedRuntimeStates } from '../../lib/agentRuntimeStates'
import { usePrivateAccess } from '../../views/website/access'
import { WebsiteCard } from '../../views/website/WebsiteCard'
import { AgentMessageRow } from '../agent/AgentMessageRow'

import { ChannelPermissionCard } from './ChannelPermissionCard'

import type { TimelineRow } from './ChannelMessages'
import type { ChannelAgent } from '../../api'

export function useChannelPermissions({
  enabled,
  privateBotId,
  agents,
  viewerId,
  teamId,
  channelId,
  onOpenSession,
}: {
  teamId: string
  channelId: string
  onOpenSession: (sessionId: string) => void
  enabled: boolean
  privateBotId?: string
  agents: ChannelAgent[]
  viewerId: string
}) {
  const owned = useMemo(
    () => (enabled ? agents.filter((agent) => agent.ownerId === viewerId) : []),
    [enabled, agents, viewerId],
  )
  const ids = useMemo(() => owned.map((agent) => agent.sessionId), [owned])
  const states = useScopedRuntimeStates(ids)
  const websites = usePrivateAccess(teamId)?.requests

  return useMemo(() => {
    const rows: TimelineRow[] = []

    for (const agent of owned) {
      const state = states.get(agent.sessionId)

      if (!state?.channelIds?.includes(channelId)) continue
      for (const wait of state.requests ?? []) {
        if (
          wait.kind !== 'agent-permission' &&
          !(wait.kind === 'authorization-rule' && wait.liveControl === true)
        )
          continue
        rows.push({
          at: wait.createdAt,
          key: `permission-${agent.sessionId}-${wait.waitId}`,
          node: (
            <ChannelPermissionCard
              teamId={teamId}
              channelId={channelId}
              agent={agent}
              waitId={wait.waitId}
              onOpenSession={onOpenSession}
            />
          ),
        })
      }
    }
    const bot = owned.find((agent) => agent.sessionId === privateBotId)

    if (bot) {
      for (const row of websites ?? []) {
        if (row.sessionId !== channelId) continue
        rows.push({
          at: Date.parse(row.createdAt),
          key: `website-${row.id}`,
          node: (
            <AgentMessageRow agent={bot} className="pr-6">
              <WebsiteCard row={row} />
            </AgentMessageRow>
          ),
        })
      }
    }

    return rows
  }, [privateBotId, owned, states, teamId, channelId, websites, onOpenSession])
}
