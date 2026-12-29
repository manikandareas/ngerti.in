import { useProactiveSettings } from '../../api/proactive'
import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { ChiefIntroduction } from '../../components/channels/ChiefIntroduction'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { t } from '../../i18n'
import { isBotRow, useAgentAvatarPicks } from '../../lib/agentAvatarChoices'

import { BoardSection } from './HomeBoard'
import { EmptyHeader, Header } from './HomeHeader'
import { InboxSection } from './HomeInbox'
import { GoalsPanel, RoutinePanel } from './HomePanels'
import { HomeWork } from './HomeWork'
import { Loading } from './parts'

import type { HomeProps } from './parts'
import type { AgentConversation } from '../../api/agent-types'
import type { ProactiveSettings } from '../../api/proactive'

function isInitialChiefSetup(
  settings: ProactiveSettings | undefined,
  sessions: AgentConversation[] | undefined,
): settings is ProactiveSettings & { chiefBotId: string; dmChannelId: string } {
  const dm = settings?.dmChannelId
  const chiefBotId = settings?.chiefBotId

  return Boolean(
    settings?.status === 'setup' &&
    dm &&
    chiefBotId &&
    sessions?.every(({ sessionId }) => sessionId === chiefBotId || sessionId === dm),
  )
}

function ChiefSetupView({
  teamId,
  settings,
  bot,
  dm,
  chiefBotId,
  onOpenConversation,
}: {
  teamId: string
  settings: ProactiveSettings
  bot: AgentConversation | undefined
  dm: string
  chiefBotId: string
  onOpenConversation: (sessionId: string) => void
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <section className="m-auto flex w-full max-w-[480px] flex-col items-center gap-4 px-5 py-8 text-center">
        <AgentAvatar
          agentId={chiefBotId}
          avatar={bot?.avatar}
          avatarBackground={bot?.avatarBackground}
          size={84}
          animated
          showBadge={false}
        />
        <h1 className="text-[26px] font-semibold tracking-tight text-primary">
          {settings.chiefName
            ? t('Meet {name}', { name: settings.chiefName })
            : t('Welcome to Ngertiin')}
        </h1>
        <ChiefIntroduction
          key={teamId}
          teamId={teamId}
          settings={settings}
          onStarted={() => onOpenConversation(dm)}
        />
      </section>
    </div>
  )
}

/**
 * The landing page: the Inbox's next question, the Board's tickets that run or
 * wait on the viewer, and their Goals and Routines, each opening its own page.
 */
export function HomeView({ teamId, onOpenConversation, onOpenLink }: HomeProps) {
  const sessions = useAgentSessions(teamId)
  const chief = useProactiveSettings(teamId)
  const picks = useAgentAvatarPicks()
  const bots = (sessions.data ?? []).filter((row) => isBotRow(row, picks.get(row.sessionId)))
  const settings = chief.data
  const bot = bots.find((row) => row.sessionId === settings?.chiefBotId)

  if (sessions.isLoading || chief.isLoading) return <Loading />
  if (isInitialChiefSetup(settings, sessions.data)) {
    return (
      <ChiefSetupView
        teamId={teamId}
        settings={settings}
        bot={bot}
        dm={settings.dmChannelId}
        chiefBotId={settings.chiefBotId}
        onOpenConversation={onOpenConversation}
      />
    )
  }

  const page = (path: string) => onOpenLink(`/teams/${encodeURIComponent(teamId)}/${path}`)

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="mx-auto w-full max-w-[720px] space-y-8 px-6 py-10">
        {sessions.data && bots.length === 0 ? (
          <EmptyHeader teamId={teamId} page={page} />
        ) : (
          <Header bots={bots} teamId={teamId} onOpenConversation={onOpenConversation} page={page} />
        )}
        <InboxSection
          teamId={teamId}
          onOpenConversation={onOpenConversation}
          onOpenLink={onOpenLink}
          page={page}
        />
        <HomeWork sessions={sessions.data ?? []} onOpenConversation={onOpenConversation} />
        <BoardSection teamId={teamId} page={page} />
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] gap-3 empty:hidden">
          <GoalsPanel teamId={teamId} onOpenConversation={onOpenConversation} />
          <RoutinePanel teamId={teamId} onOpenConversation={onOpenConversation} />
        </div>
      </div>
    </div>
  )
}
