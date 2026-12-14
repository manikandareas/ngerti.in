import { Bot, Users } from 'lucide-react'
import { AgentAvatar } from '../AgentAvatar'
import { threadRuntimeName } from '../panel/threadBadges'
import { Empty, Row, Section, LiveDot } from '../../secondary-sidebar/rows'
import { presenceLabel } from '../../secondary-sidebar/rowLabels'
import { t } from '../../../i18n'
import type { ChannelAgent } from '../../../api/agent-types'

export function GroupHero({ title, agents }: { title: string; agents: ChannelAgent[] }) {
  const online = agents.filter(
    (agent) => agent.presence && agent.presence.state !== 'offline',
  ).length

  return (
    <>
      <header className="flex shrink-0 flex-col items-center px-4 pt-5 pb-2 text-center">
        <div className="flex -space-x-5">
          {agents.length === 0 && (
            <span className="flex size-[72px] items-center justify-center rounded-[22px] bg-[rgba(var(--color-text-base),0.05)]">
              <Users className="size-8 text-tertiary" />
            </span>
          )}
          {agents.slice(0, 3).map((agent) => (
            <span key={agent.sessionId} className="flex rounded-full bg-surface-sheet p-[3px]">
              <span
                className="flex rounded-full p-1.5"
                style={{
                  background: `rgba(var(--color-avatar-${agent.avatarBackground && agent.avatarBackground !== 'none' ? agent.avatarBackground : 'slate'}),0.3)`,
                }}
              >
                <AgentAvatar
                  agentId={agent.sessionId}
                  avatar={agent.avatar}
                  avatarBackground={agent.avatarBackground}
                  provider={agent.provider}
                  size={60}
                  showBadge={false}
                />
              </span>
            </span>
          ))}
          {agents.length > 3 && (
            <span className="z-10 flex size-[78px] items-center justify-center rounded-full bg-surface-sheet p-1 text-[15px] font-semibold text-secondary">
              +{agents.length - 3}
            </span>
          )}
        </div>
        <h2 className="mt-2 w-full truncate text-[17px] font-semibold text-main">{title}</h2>
        <p className="text-[12px] text-tertiary">
          {agents.length
            ? `${agents.length} ${t('Bots')} · ${online} ${t('online')}`
            : t('No Bots yet')}
        </p>
      </header>
      <Section id="members" title={t('Bots')} count={agents.length}>
        {agents.length === 0 ? (
          <Empty
            compact
            icon={<Bot />}
            title={t('No Bots yet')}
            note={t('Bots added to this group show here.')}
          />
        ) : (
          <ul>
            {agents.map((agent) => (
              <Row
                key={agent.sessionId}
                icon={
                  <span className="relative">
                    <AgentAvatar
                      agentId={agent.sessionId}
                      avatar={agent.avatar}
                      avatarBackground={agent.avatarBackground}
                      provider={agent.provider}
                      size={24}
                      showBadge={false}
                    />
                    {agent.presence && <LiveDot live={agent.presence.state !== 'offline'} />}
                  </span>
                }
                title={agent.title}
                note={[
                  threadRuntimeName(agent.provider, undefined),
                  agent.presence && presenceLabel(agent.presence),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                muted={agent.presence?.state === 'offline'}
              />
            ))}
          </ul>
        )}
      </Section>
    </>
  )
}
