import { useState } from 'react'

import { api } from '../../api'
import { t } from '../../i18n'
import { formatResetsIn } from '../../lib/runtimeQuota'
import { AgentAvatar } from '../agent/AgentAvatar'
import { requestAgentMenu } from '../agent/panel/agentMenuRequest'
import { FailureRow } from '../agent/panel/FailureRow'
import { Button } from '../ui/button'
import { toast } from '../ui/toast'

import { ChannelReplyFix } from './ChannelReplyFix'

import type { ChannelFixes } from './ChannelReplyFix'
import type { ReplyFailedCause } from './replyFix'
import type { AgentTimelineEvent } from '../../api'

/** An `agent_reply_failed` line: the agent, whether it was the cause, and when its usage returns. */
type ReplyFailedEvent = AgentTimelineEvent & {
  agentId?: string
  cause?: ReplyFailedCause
  resetsAt?: string
  /** Where the account's holder verifies it, when its provider holds it until they do. */
  verifyUrl?: string
}

/**
 * An agent could not reply: what happened and why (the server's line), when its
 * usage returns, and the fix. Only the latest line offers it; Switch runtime, and
 * Verify for an account its provider holds, only to the agent's owner.
 */
export function ChannelReplyFailed({
  event,
  agents = [],
  channelId,
  teamId,
  actionable,
  ownedAgents,
  onOpenSession,
  fixes = {},
}: {
  event: ReplyFailedEvent
  agents?: import('../../api').ChannelAgent[]
  channelId: string
  teamId: string
  actionable: boolean
  /** The viewer's own agents: only an agent's owner can move it. */
  ownedAgents: ReadonlySet<string>
  onOpenSession: (sessionId: string) => void
  /** What the workspace lends to repair the agent, such as its runtime settings. */
  fixes?: ChannelFixes
}) {
  const [retrying, setRetrying] = useState(false)
  const agentId = event.agentId
  const agent = agents.find((candidate) => candidate.sessionId === agentId)
  const resets = event.cause === 'usage_limit' ? formatResetsIn(event.resetsAt) : null
  const owns = actionable && ownedAgents.has(agentId ?? '')
  const canSwitch = owns && event.cause !== undefined && event.cause !== 'other'
  const verifyUrl = owns ? event.verifyUrl : undefined
  const retry = () => {
    if (!agentId) return
    setRetrying(true)
    api
      .agentWakeChannelAgent(channelId, teamId, agentId)
      .catch((error: unknown) => toast.apiError(t('Could not retry'), error))
      .finally(() => setRetrying(false))
  }
  const switchAgent = () => {
    if (!agentId) return
    requestAgentMenu(agentId)
    onOpenSession(agentId)
  }

  return (
    <div className="flex items-end gap-2">
      {agent && <span className="cb-failed-face"><AgentAvatar agentId={agent.sessionId} avatar={agent.avatar} provider={agent.provider} size={28} /></span>}
    <FailureRow
      tone={event.cause === 'usage_limit' ? 'warning' : 'error'}
      fix={
        verifyUrl ? (
          <Button
            size="sm"
            variant="secondary"
            nativeButton={false}
            render={<a href={verifyUrl} target="_blank" rel="noopener noreferrer" />}
          >
            {t('Verify with Anthropic')}
          </Button>
        ) : (
          actionable &&
          agentId && (
            <ChannelReplyFix
              teamId={teamId}
              agentId={agentId}
              cause={event.cause}
              fixes={fixes}
              onFixed={retry}
            />
          )
        )
      }
      onSwitchAgent={canSwitch && agentId ? switchAgent : undefined}
      onRetry={actionable && agentId ? retry : undefined}
      retrying={retrying}
    >
      {event.text}
      {resets && <> {t('Usage {resets}.', { resets })}</>}
    </FailureRow>
    </div>
  )
}
