import { ChevronRight } from 'lucide-react'

import { t } from '../../i18n'
import { AgentAvatar } from '../agent/AgentAvatar'
import { StatusLabel } from '../agent/panel/ThreadBadge'
import { useThreadStatus } from '../agent/panel/useThreadStatus'
import { PX_BRANCH } from '../ui/chatGlyphs'
import { PixelIcon } from '../ui/PixelIcon'

import type { AgentTimelineDelegate, AgentTimelineEvent } from '../../api'

function Who({ agent }: { agent: AgentTimelineDelegate }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <AgentAvatar
        agentId={agent.sessionId}
        avatar={agent.avatar}
        avatarBackground={agent.avatarBackground}
        provider={agent.provider}
        face={Boolean(agent.avatar)}
        showBadge={false}
        size={18}
      />
      <span className="truncate font-medium text-main">{agent.title}</span>
    </span>
  )
}

/** A line in the chat: one of its agents handed work to a Bot or Task; opens where it went. */
export function ChannelDelegation({
  event,
  teamId,
  onOpenSession,
}: {
  event: AgentTimelineEvent
  teamId: string
  onOpenSession: (sessionId: string) => void
}) {
  const delegation = event.delegation
  const { title, status } = useThreadStatus(delegation?.to.sessionId ?? null, teamId)

  if (!delegation) return null
  const to = { ...delegation.to, title: title ?? delegation.to.title }

  return (
    <div className="flex items-center gap-3 py-1">
      <span className="h-px flex-1 bg-surface-sunken" />
      <button
        type="button"
        onClick={() => onOpenSession(to.sessionId)}
        title={t('Open “{name}”', { name: to.title })}
        className="group/delegation cb-px-tile inline-flex min-w-0 max-w-[80%] items-center gap-2 px-3 py-1.5 text-[12px] text-secondary transition-colors hover:bg-state-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-line-focus"
      >
        <PixelIcon rows={PX_BRANCH} size={1.6} className="shrink-0 text-link" />
        <Who agent={delegation.from} />
        <span className="shrink-0">{t('delegated to')}</span>
        <Who agent={to} />
        {status !== 'loading' && status !== 'unavailable' && (
          <StatusLabel status={status} pending={false} />
        )}
        <ChevronRight
          aria-hidden
          className="size-3.5 shrink-0 text-tertiary opacity-0 transition-opacity group-hover/delegation:opacity-100"
        />
      </button>
      <span className="h-px flex-1 bg-surface-sunken" />
    </div>
  )
}
