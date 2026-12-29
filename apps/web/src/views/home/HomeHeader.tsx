import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { openBotChannel } from '../../components/channels/botChannel'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { useInboxBadge } from '../../components/sidebar/use-inbox-badge'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { useAgentRuntimeStates } from '../../lib/agentRuntimeStates'
import { runtimeTurnActive } from '../../lib/runtimeExecution'

import { Pill } from './parts'

import type { OpenPage } from './parts'
import type { AgentConversation } from '../../api/agent-types'

// ─── Header ────────────────────────────────────────────────────────────────

function Greeting() {
  const name = useCurrentUser()?.name.split(' ')[0]
  const hour = new Date().getHours()
  const greeting =
    hour < 12 ? t('Good morning') : hour < 18 ? t('Good afternoon') : t('Good evening')

  return (
    <h1 className="break-words text-[26px] font-semibold tracking-tight text-primary">
      {name && !name.includes('@') ? `${greeting}, ${name}` : greeting}
    </h1>
  )
}

export function Header({
  bots,
  teamId,
  onOpenConversation,
  page,
}: {
  bots: AgentConversation[]
  teamId: string
  onOpenConversation: (id: string) => void
  page: OpenPage
}) {
  const states = useAgentRuntimeStates()
  const inbox = useInboxBadge(teamId)
  const running = bots.filter((bot) =>
    runtimeTurnActive(states.get(bot.sessionId) ?? bot.runtimeState),
  ).length

  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <Greeting />
        <div className="mt-1 flex flex-wrap items-center gap-3 text-[14px] text-secondary">
          {inbox > 0 && (
            <button
              type="button"
              className="hover:text-primary hover:underline"
              onClick={() => page('inbox')}
            >
              {t('{count} in Inbox', { count: inbox })}
            </button>
          )}
          {running > 0 && <span>{t('Bots running · {count}', { count: running })}</span>}
          {!inbox && !running && <span>{t('Choose a Bot or start a task.')}</span>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {bots.slice(0, 5).map((bot) => (
          <button
            type="button"
            key={bot.sessionId}
            className="flex max-w-28 flex-col items-center gap-1 rounded-xl px-2 py-1 text-xs text-secondary hover:bg-state-hover hover:text-main"
            onClick={() =>
              openBotChannel(teamId, bot.sessionId, (key) =>
                onOpenConversation(key.slice('agent-session:'.length)),
              )
            }
            title={t('Chat with {name}', { name: bot.title })}
          >
            <AgentAvatar
              agentId={bot.sessionId}
              avatar={bot.avatar}
              avatarBackground={bot.avatarBackground}
              size={40}
              animated
              showBadge={false}
            />
            <span className="max-w-full truncate">{bot.title}</span>
          </button>
        ))}
      </div>
    </header>
  )
}

export function EmptyHeader({ teamId, page }: { teamId: string; page: OpenPage }) {
  return (
    <header>
      <Greeting />
      <p className="mt-2 text-sm text-secondary">
        {t('Start a task or create a Bot for ongoing work.')}
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Pill
          primary
          onClick={() => {
            setSidebarMode(teamId, 1)
            page('agent')
          }}
        >
          {t('New task')}
        </Pill>
        <Pill
          onClick={() => {
            setSidebarMode(teamId, 0)
            page('agent')
          }}
        >
          {t('New Bot')}
        </Pill>
      </div>
    </header>
  )
}
