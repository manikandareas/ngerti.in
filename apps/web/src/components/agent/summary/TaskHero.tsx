import { ListTodo } from 'lucide-react'

import { t } from '../../../i18n'
import { chip } from '../../secondary-sidebar/rows'
import { AgentAvatar } from '../AgentAvatar'
import { AgentProviderIcon } from '../panel/icons'
import { threadRuntimeName } from '../panel/threadBadges'

import { ChatSummaryTaskActions } from './ChatSummaryTaskActions'

import type { AgentConversation } from '../../../api/agent-types'

export function TaskHero({
  teamId,
  conversation,
  origin,
  working,
  onOpenSession,
}: {
  teamId: string
  conversation?: AgentConversation
  origin?: AgentConversation
  working: boolean
  onOpenSession: (sessionId: string) => void
}) {
  return (
    <header className="relative flex shrink-0 flex-col items-center px-4 pt-5 pb-2 text-center">
      {conversation && (
        <div className="absolute top-0 right-0">
          <ChatSummaryTaskActions conversation={conversation} teamId={teamId} compact />
        </div>
      )}
      <span className="relative flex size-[72px] items-center justify-center rounded-[22px] bg-[rgba(var(--color-text-base),0.05)]">
        {conversation ? (
          <AgentProviderIcon provider={conversation.agentRuntime} className="size-9" />
        ) : (
          <ListTodo className="size-8 text-tertiary" />
        )}
        {conversation && (
          <span
            className={`absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full ring-[3px] ring-[rgb(var(--color-surface-sheet))] ${working ? 'bg-success' : 'bg-line-control'}`}
          />
        )}
      </span>
      <h2 className="mt-3 line-clamp-2 w-full text-[17px] font-semibold text-main">
        {conversation?.title || t('Task')}
      </h2>
      <p className="text-[12px] text-tertiary">
        {[
          threadRuntimeName(conversation?.agentRuntime, conversation?.runtimeLabel),
          conversation && (working ? t('Working') : t('Idle')),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {origin && (
        <button
          type="button"
          onClick={() => onOpenSession(origin.sessionId)}
          className={`${chip} mt-3 max-w-full pl-1`}
        >
          <AgentAvatar
            agentId={origin.sessionId}
            avatar={origin.avatar}
            avatarBackground={origin.avatarBackground}
            provider={origin.agentRuntime}
            size={20}
            showBadge={false}
          />
          <span className="truncate">
            {conversation?.projectFork ? t('Forked from') : t('From')} {origin.title}
          </span>
        </button>
      )}
    </header>
  )
}
