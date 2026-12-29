import { ArrowUpRight } from 'lucide-react'

import { chatTime } from '../../components/sidebar/chat-preview'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { attentionInputRequests } from '../../lib/agentInputRequests'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { runtimeTurnActive, runtimeBackgroundRunning } from '../../lib/runtimeExecution'

import { SectionHead } from './parts'

import type { HomeProps } from './parts'
import type { AgentConversation } from '../../api/agent-types'

export function HomeWork({
  sessions,
  onOpenConversation,
}: Pick<HomeProps, 'onOpenConversation'> & { sessions: AgentConversation[] }) {
  const states = useAgentRuntimeStates()
  const rows = sessions
    .filter(
      (row) => !row.archivedAt && row.kind !== 'channel' && !isBotRow(row) && !row.parentSessionId,
    )
    .map((row) => {
      const state = states.get(row.sessionId) ?? row.runtimeState
      const waiting = attentionInputRequests(row).length > 0 || Boolean(row.signInRequest)
      const working =
        runtimeTurnActive(state) || runtimeBackgroundRunning(state) || Boolean(row.activeRun)

      return { row, priority: waiting ? 2 : working ? 1 : 0 }
    })
    .sort((a, b) => b.priority - a.priority || b.row.lastActiveAt.localeCompare(a.row.lastActiveAt))
    .slice(0, 5)

  if (!rows.length) return null

  return (
    <section>
      <SectionHead title={t('Recent tasks')} />
      <ul className="divide-y divide-line-control/60">
        {rows.map(({ row, priority }) => (
          <li key={row.sessionId}>
            <button
              type="button"
              onClick={() => onOpenConversation(row.sessionId)}
              className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-state-hover"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-primary">
                  {row.title || row.firstMessage || t('Untitled task')}
                </span>
                {row.lastMessage?.text && (
                  <span className="mt-1 block truncate text-[13px] text-secondary">
                    {row.lastMessage.text}
                  </span>
                )}
              </span>
              <span
                className={
                  priority === 2 ? 'text-xs text-status-attention' : 'text-xs text-secondary'
                }
              >
                {priority === 2
                  ? t('Needs your input')
                  : priority === 1
                    ? t('Running')
                    : chatTime(row.lastActiveAt)}
              </span>
              <ArrowUpRight className="size-4 shrink-0 text-tertiary" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
