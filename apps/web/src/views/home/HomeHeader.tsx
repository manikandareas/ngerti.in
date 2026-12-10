import { Laptop, Plus, Terminal } from 'lucide-react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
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
    <p className="mt-6 text-[13.5px] text-tertiary">
      {name ? `${greeting}, ${name}` : greeting}{' '}
      <span className="home-wave" role="img" aria-label={t('waving hand')}>
        👋
      </span>
    </p>
  )
}

export function Header({ bots, teamId }: { bots: AgentConversation[]; teamId: string }) {
  const states = useAgentRuntimeStates()
  const inbox = useInboxBadge(teamId)
  const running = bots.filter((bot) => runtimeTurnActive(states.get(bot.sessionId))).length

  return (
    <header>
      {/* Overlapped at rest; hovering the row spreads the faces apart. */}
      <div className="group flex items-center">
        {bots.slice(0, 8).map((bot, i) => (
          <span
            key={bot.sessionId}
            style={{ zIndex: bots.length - i }}
            className="relative -ml-6 transition-[margin,transform] duration-200 ease-out first:ml-0 hover:-translate-y-0.5 group-hover:ml-3 group-hover:first:ml-0"
          >
            <AgentAvatar
              agentId={bot.sessionId}
              avatar={bot.avatar}
              avatarBackground={bot.avatarBackground}
              size={56}
              animated
              // Overlapping sprites: no ring to slice them, no badge to cover the next face.
              showBadge={false}
            />
          </span>
        ))}
      </div>
      <Greeting />
      <h1 className="mt-1 text-[26px] font-semibold tracking-tight text-primary">
        {t('While you were away, your Bots kept working')}
      </h1>
      <div className="mt-1.5 text-[14px] text-tertiary">
        {t('{inbox} in Inbox · {running} Bots running', { inbox, running })}
      </div>
    </header>
  )
}

export function EmptyHeader({ teamId, page }: { teamId: string; page: OpenPage }) {
  const steps = [
    {
      icon: Laptop,
      title: t('Connect a Computer'),
      note: t('Pair your Mac so Tasks run on it'),
      cta: t('Connect'),
      onPress: () => page('agents'),
    },
    {
      icon: Plus,
      title: t('Add a Bot'),
      note: t('A teammate with its own instructions'),
      cta: t('Add Bot'),
      onPress: () => {
        setSidebarMode(teamId, 0)
        page('agent')
      },
    },
    {
      icon: Terminal,
      title: t('Start a task'),
      note: t('Ask for one thing and watch it run'),
      cta: t('New task'),
      onPress: () => {
        setSidebarMode(teamId, 1)
        page('agent')
      },
    },
  ]

  return (
    <header>
      <Greeting />
      <h1 className="mt-1 text-[26px] font-semibold tracking-tight text-primary">
        {t('Your workspace is ready')}
      </h1>
      <p className="mt-1.5 text-[14px] text-tertiary">
        {t('Add a Bot and connect a Computer, and their work shows up here.')}
      </p>
      <div className="mt-6 grid grid-cols-3 gap-3">
        {steps.map((step, i) => (
          <div key={step.title} className="flex flex-col rounded-2xl bg-surface-sunken p-4">
            <span className="text-[12px] text-tertiary">{t('Step {n}', { n: i + 1 })}</span>
            <step.icon className="mt-3 size-4 text-secondary" />
            <span className="mt-2 text-[14px] font-medium text-primary">{step.title}</span>
            <span className="mt-0.5 flex-1 text-[12.5px] text-tertiary">{step.note}</span>
            <span className="mt-3">
              <Pill primary={i === 0} onClick={step.onPress}>
                {step.cta}
              </Pill>
            </span>
          </div>
        ))}
      </div>
    </header>
  )
}
