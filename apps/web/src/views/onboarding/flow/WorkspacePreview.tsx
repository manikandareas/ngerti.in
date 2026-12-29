import { ArrowUp, Plus, Search } from 'lucide-react'
import { memo, useLayoutEffect, useRef, useState } from 'react'

import { Avatar } from '../../../components/Avatar'
import { ChatIcon } from '../../../components/channels/channelParts'
import { ModeTitle } from '../../../components/sidebar/ModeTitle'
import { SidebarSectionList } from '../../../components/sidebar/sections-list'
import {
  SidebarMarketplace,
  WorkspaceShortcuts,
} from '../../../components/sidebar/WorkspaceShortcuts'
import { t } from '../../../i18n'

import type { Item, Section } from '../../../components/sidebar/types'
import type { UserInfo } from '../../../types'

const noop = () => {}
// The window is drawn at the app's own size, then scaled whole to sit in its column.
const WINDOW = { width: 720, height: 560 }
const FILL = 0.76
const never = () => false
const TEAM = 'preview-team'

type Bot = { id: string; name: string; avatar: string; preview: string; time: string }

const BOTS: Bot[] = [
  {
    id: 'bot-vermeer',
    name: 'Vermeer',
    avatar: '01-vermeer-girl',
    preview: t('Drafted this week’s launch notes'),
    time: '9:41',
  },
  {
    id: 'bot-ada',
    name: 'Ada',
    avatar: '07-ada',
    preview: t('Tests pass on main. Merging.'),
    time: '9:12',
  },
  {
    id: 'bot-mona',
    name: 'Mona',
    avatar: '03-mona-lisa',
    preview: t('Inbox is clear, 3 replies sent'),
    time: t('Mon'),
  },
]

function botItem({ id, name, avatar, preview, time }: Bot): Item {
  return {
    key: `agent-session:${id}`,
    label: name,
    preview,
    time,
    bot: true,
    enabled: true,
    iconNode: <ChatIcon faces={[{ id, name, agent: { avatar } }]} title={name} sidebar />,
  }
}

const SECTIONS: Section[] = [{ items: BOTS.map(botItem) }]

const PreviewRows = memo(function PreviewRows() {
  return (
    <>
      {/* The window's own row: traffic lights only, no controls. */}
      <div className="flex h-11 flex-shrink-0 items-center gap-2 px-4">
        {['#ff5f57', '#febc2e', '#28c840'].map((color) => (
          <span key={color} className="size-3 rounded-full" style={{ background: color }} />
        ))}
      </div>
      <ModeTitle
        mode="flow"
        attention={false}
        change={noop}
        newMenu={
          <>
            {[Search, Plus].map((Icon, i) => (
              <span
                key={i}
                className="grid size-9 place-items-center rounded-full border border-line-control/80 bg-state-hover text-primary"
              >
                <Icon size={19} strokeWidth={1.75} />
              </span>
            ))}
          </>
        }
      />
      <nav className="min-h-0 flex-1 overflow-hidden px-2 pt-3">
        <SidebarSectionList
          sections={SECTIONS}
          scope={{ kind: 'team', teamId: TEAM }}
          active={`agent-session:${BOTS[0].id}`}
          teamView
          newChatActive={false}
          archivingIds={new Set()}
          isGroupCollapsed={never}
          toggleGroup={noop}
          favoriteMatch={() => undefined}
          canFavorite={never}
          toggleFavorite={noop}
          onItemMenu={noop}
          onSelect={noop}
        />
      </nav>
    </>
  )
})

/**
 * A still of the app the workspace will become, drawn from the real sidebar parts with
 * sample Bots. The team badge follows the workspace name as it is typed.
 */
export function WorkspacePreview({ name, user }: { name: string; user: UserInfo }) {
  const label = name.trim() || t('Workspace')
  const first = BOTS[0]
  const stage = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(() => (typeof ResizeObserver === 'undefined' ? 1 : 0))

  useLayoutEffect(() => {
    const el = stage.current

    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      setScale(Math.min(1, (entry.contentRect.height * FILL) / WINDOW.height))
    })

    observer.observe(el)

    return () => observer.disconnect()
  }, [])

  return (
    <div ref={stage} className="flex h-full w-full items-center">
      {scale > 0 && (
        <div
          inert
          aria-hidden
          style={{ ...WINDOW, transform: `scale(${String(scale)})` }}
          className="sidebar-surface flex flex-shrink-0 origin-left select-none overflow-hidden rounded-l-xl border-y border-l border-line-control/60 shadow-[0_24px_60px_-28px_rgba(0,0,0,0.45)]"
        >
          <div className="flex w-[260px] flex-shrink-0 flex-col border-r border-line-control/60">
            <PreviewRows />
            <WorkspaceShortcuts active="team.chats" onSelect={noop} inboxCount={0} />
            <div className="flex items-center gap-3 px-4 pb-4 pt-2">
              <span className="relative shrink-0">
                <Avatar
                  userId={user.id}
                  src={user.avatarURL}
                  name={user.name || user.email}
                  size={32}
                />
                <Avatar
                  name={label}
                  size={16}
                  className="absolute -bottom-1 -right-1.5 rounded-[5px] ring-2 ring-surface-canvas"
                />
              </span>
              <SidebarMarketplace active="team.chats" onSelect={noop} />
            </div>
          </div>
          {/* The open Bot's chat: its latest exchange over a waiting composer. */}
          <div className="flex min-w-0 flex-1 flex-col bg-main">
            <div className="flex h-11 items-center gap-2 px-4 text-[13px] font-medium text-main">
              <ChatIcon
                faces={[{ id: first.id, name: first.name, agent: { avatar: first.avatar } }]}
                title={first.name}
                size={18}
              />
              {first.name}
            </div>
            <div className="flex-1 space-y-4 px-5 pt-4">
              <div className="ml-auto w-fit max-w-[80%] rounded-2xl bg-state-selected px-3.5 py-2 text-[13px] text-main">
                {t('Draft the launch notes from this week’s merged work')}
              </div>
              <div className="space-y-2 text-[13px] leading-relaxed text-secondary">
                <p className="text-main">{t('Done. Here are three highlights and a fix.')}</p>
                <div className="h-2 w-[86%] rounded-full bg-state-selected" />
                <div className="h-2 w-[72%] rounded-full bg-state-selected" />
                <div className="h-2 w-[64%] rounded-full bg-state-selected" />
              </div>
            </div>
            <div className="m-4 flex h-20 items-start justify-between rounded-2xl border border-line-control/70 p-4">
              <span className="text-[13px] text-tertiary">
                {t('Message')} {first.name}…
              </span>
              <span className="flex size-7 items-center justify-center self-end rounded-lg bg-state-selected text-tertiary">
                <ArrowUp className="size-4" strokeWidth={2.4} />
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
