// Redesign: a Group Chat's summary and its workspace dock as one sidebar with tabs, as the Bot
// sidebar does for a Bot chat. A group has several Bots, so the workspace tabs show one at a time.
import { clsx } from 'clsx'
import { useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { threadRuntimeName } from '../../components/agent/panel/threadBadges'
import { useChannel } from '../../components/channels/useChannel'
import { GROUP, TEAM, USER } from '../fixtures'

import { ComputerPane } from './ComputerPane'
import { FilesPane } from './FilesPane'
import { BrowserPane } from './panes'
import { GoalsSection, LiveDot, RoutineSection, Row, Section } from './sections'
import { presenceLabel } from '../../components/secondary-sidebar/rowLabels'
import { chip } from '../../components/secondary-sidebar/rows'
import { SharePopover } from './SharePopover'
import { Sidebar } from './Sidebar'
import { TerminalPane } from './TerminalPane'

import type { ChannelAgent } from '../../api'

const TABS = ['Group', 'Files', 'Computer', 'Browser', 'Terminal'] as const

type Tab = (typeof TABS)[number]

/** A Bot's own tint as a soft fill, as the Bot sidebar's hero wears it; None falls back to slate. */
function tint(background: string | undefined) {
  return `rgba(var(--color-avatar-${!background || background === 'none' ? 'slate' : background}), 0.3)`
}

function Face({ bot, size }: { bot: ChannelAgent; size: number }) {
  return (
    <AgentAvatar
      agentId={bot.sessionId}
      avatar={bot.avatar}
      avatarBackground={bot.avatarBackground}
      provider={bot.provider}
      size={size}
      showBadge={false}
    />
  )
}

/** The group, large: its Bots side by side, and its name under them. */
function Hero({ title, members }: { title: string; members: ChannelAgent[] }) {
  const online = members.filter((bot) => bot.presence?.state !== 'offline').length

  return (
    <header className="flex shrink-0 flex-col items-center px-5 pt-8 pb-5 text-center">
      <div className="flex -space-x-5">
        {members.slice(0, 3).map((bot) => (
          // The sheet's colour behind each tint, so an overlapping face covers the one before it.
          <span
            key={bot.sessionId}
            className="flex rounded-full bg-[rgb(var(--color-surface-sheet))] p-[3px]"
          >
            <span
              className="flex rounded-full p-1.5"
              style={{ background: tint(bot.avatarBackground) }}
            >
              <Face bot={bot} size={60} />
            </span>
          </span>
        ))}
        {members.length > 3 && (
          <span className="z-10 flex size-[78px] items-center justify-center rounded-full bg-[rgb(var(--color-surface-sheet))] p-[3px]">
            <span className="ssr-icon flex size-full items-center justify-center rounded-full text-[15px] font-semibold text-secondary">
              +{members.length - 3}
            </span>
          </span>
        )}
      </div>
      <h2 className="mt-2 w-full truncate text-[17px] font-semibold text-main">{title}</h2>
      <p className="text-[12px] text-tertiary">
        {members.length} {members.length === 1 ? 'Bot' : 'Bots'} · {online} online
      </p>
    </header>
  )
}

function MembersSection({ members }: { members: ChannelAgent[] }) {
  if (!members.length) return null

  return (
    <Section id="members" title="Bots" count={members.length}>
      <ul>
        {members.map((bot) => (
          <Row
            key={bot.sessionId}
            icon={
              <span className="relative">
                <Face bot={bot} size={24} />
                <LiveDot live={bot.presence?.state !== 'offline'} />
              </span>
            }
            title={bot.title}
            note={[
              threadRuntimeName(bot.provider, undefined),
              bot.presence && presenceLabel(bot.presence),
            ]
              .filter(Boolean)
              .join(' · ')}
            muted={bot.presence?.state === 'offline'}
          />
        ))}
      </ul>
    </Section>
  )
}

/** Whose workspace the Files, Computer and Terminal tabs show. */
function BotPicker({
  members,
  bot,
  onPick,
}: {
  members: ChannelAgent[]
  bot: string
  onPick: (bot: string) => void
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Bot workspace"
      className="flex shrink-0 flex-wrap gap-1.5 px-4 pt-3"
    >
      {members.map((each) => (
        <button
          key={each.sessionId}
          type="button"
          role="radio"
          aria-checked={each.sessionId === bot}
          onClick={() => onPick(each.sessionId)}
          className={clsx(chip, 'pl-1 aria-checked:bg-state-selected aria-checked:font-medium')}
        >
          <Face bot={each} size={20} />
          {each.title}
        </button>
      ))}
    </div>
  )
}

function GroupTab({ members }: { members: ChannelAgent[] }) {
  const { chat } = useChannel(TEAM, GROUP)

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-6">
      {/* An untitled group has an empty title, so `||`, as the chat's own header does. */}
      <Hero title={chat?.title || 'Group Chat'} members={members} />
      <div className="ssr-stack flex shrink-0 flex-col">
        <MembersSection members={members} />
        <GoalsSection sessionId={GROUP} members={members} />
        <RoutineSection sessionId={GROUP} members={members} />
      </div>
    </div>
  )
}

/** The titlebar's Share button, over the redesigned card; fed as ChannelPane feeds the production one. */
export function GroupShare() {
  const { detail, chat, agents, refresh } = useChannel(TEAM, GROUP)

  return (
    <SharePopover
      sessionId={GROUP}
      teamId={TEAM}
      title={chat?.title || 'Group Chat'}
      currentUserId={USER.id}
      canManage={detail?.isOwner === true || detail?.canManage === true}
      channel={
        detail
          ? {
              agents,
              ownerId: detail.owner?.id ?? (detail.isOwner ? USER.id : ''),
              onAgentsChange: refresh,
            }
          : undefined
      }
    />
  )
}

/** Replaces both the Group Chat summary and the workspace dock beside a Group Chat. */
export function GroupSidebar() {
  const [tab, setTab] = useState<Tab>('Group')
  const [picked, setPicked] = useState<string>()
  const { agents } = useChannel(TEAM, GROUP)
  const bot = agents.find((each) => each.sessionId === picked)?.sessionId ?? agents[0]?.sessionId

  function body() {
    if (tab === 'Group') return <GroupTab members={agents} />
    if (tab === 'Browser') return <BrowserPane />
    if (!bot) return null

    // Keyed by Bot: each has its own folder, screen and shell.
    return (
      <>
        <BotPicker members={agents} bot={bot} onPick={setPicked} />
        {tab === 'Files' && <FilesPane key={bot} sessionId={bot} />}
        {tab === 'Computer' && <ComputerPane key={bot} sessionId={bot} />}
        {tab === 'Terminal' && <TerminalPane key={bot} />}
      </>
    )
  }

  return (
    <Sidebar
      label="Group sidebar"
      replaces="Group Chat summary"
      tabs={TABS}
      tab={tab}
      onSelect={setTab}
    >
      {body()}
    </Sidebar>
  )
}
