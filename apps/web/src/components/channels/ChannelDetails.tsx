import { Plus } from 'lucide-react'
import { api } from '../../api'
import { t } from '../../i18n'
import { ChatSummaryPanel } from '../agent/summary/ChatSummaryPanel'
import { toast } from '../ui/toast'
import { BotDetailsPanel } from './BotDetails'
import { BotRuntime } from './BotRuntime'
import { showBotQuestion } from './showBotQuestion'

import type { ChannelPaneModel } from './useChannelPane.ts'

export function ChannelDetails({ channelPane }: { channelPane: ChannelPaneModel }) {
  const {
    teamId,
    channelId,
    user,
    onOpenSession,
    onOpenNgertiinLink,
    detail,
    agents,
    refresh,
    summaryOpen,
    groupSummary,
    scrollRef,
    title,
    bot,
    botState,
    botOwned,
    needsRuntime,
    questions,
  } = channelPane

  return (
    <>
      {bot && (
        <BotDetailsPanel
          botRuntime={channelPane.controls.modelSession && <BotRuntime {...channelPane.controls} />}
          routineAction={
            channelPane.draftRoutine && (
              <button
                type="button"
                title={t('Draft a routine request in chat')}
                onClick={channelPane.draftRoutine}
                className="flex size-7 shrink-0 items-center justify-center rounded-full text-secondary hover:bg-state-hover hover:text-main focus-visible:ring-2 focus-visible:ring-line-focus"
                aria-label={t('Add routine')}
              >
                <Plus className="size-4" />
              </button>
            )
          }
          sidebarOwner={channelId}
          teamId={teamId}
          bot={bot}
          title={title}
          agents={agents}
          needsRuntime={needsRuntime}
          owned={botOwned}
          botState={botState}
          onEdited={refresh}
          onOpenSession={onOpenSession}
          onOpenLink={onOpenNgertiinLink}
          onOpenQuestion={(id) =>
            showBotQuestion(scrollRef.current, teamId, id, onOpenNgertiinLink)
          }
          credentials={questions.credentials}
        />
      )}
      {groupSummary && (
        <ChatSummaryPanel
          sidebarOwner={channelId}
          sidebarAgents={detail ? agents : undefined}
          key={channelId}
          open={summaryOpen}
          sessionId={channelId}
          teamId={teamId}
          label={t('Group Chat summary')}
          groupAgents={agents}
          groupTitle={title}
          lead={
            detail?.isOwner ? (
              <section className="px-4 py-3">
                <label className="block text-[12px] font-medium text-secondary">
                  {t('Group Lead')}
                  <select
                    className="mt-1.5 w-full rounded-md border border-main bg-main px-2 py-1.5 text-[13px] text-main"
                    value={detail.leadAgentSessionId ?? ''}
                    onChange={(event) => {
                      void api
                        .agentSetGroupLead(channelId, teamId, event.target.value || null)
                        .then(() => refresh())
                        .catch((error: unknown) =>
                          toast.apiError(t('Could not change Group Lead'), error),
                        )
                    }}
                  >
                    <option value="">{t('No lead')}</option>
                    {agents.map((agent) => (
                      <option key={agent.sessionId} value={agent.sessionId}>
                        {agent.title}
                        {agent.isChiefOfStaff ? ' · Chief of Staff' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </section>
            ) : undefined
          }
          groupRoutineBots={
            detail?.isOwner ? agents.filter((agent) => agent.ownerId === user.id) : undefined
          }
          onOpenLink={onOpenNgertiinLink ?? (() => false)}
          onOpenSession={onOpenSession}
          onOpenRequest={onOpenSession}
          requests={[]}
          requestsLoaded
          requestsFailed={false}
        />
      )}
    </>
  )
}
