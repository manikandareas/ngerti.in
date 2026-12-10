import clsx from 'clsx'
import { Plus as PlusIcon, ArrowLeft } from 'lucide-react'
import { useMemo, useState } from 'react'

import { SearchBox } from '../../components/Toolbar'
import { AuditLogView } from '../AuditLogView'
import { ArchivedChatsView } from '../ArchivedChatsView'
import { TeamMembersView } from '../TeamMembersView'
import { Button } from '../../components/ui/button'
import { UiIcon } from '../../components/ui/ui-icon'
import { ToolbarSlotsContext } from '../../hooks/useToolbarControls'
import { ToolbarPrimaryActionContext } from '../../hooks/useToolbarPrimaryAction'
import { WorkspaceTabContext } from '../../hooks/useWorkspaceTab'
import { t } from '../../i18n'
import { AgentMemoriesView } from '../AgentMemoriesView'
import { TeamSkillsView } from '../TeamSkillsView'

import type { ToolbarPrimaryAction } from '../../hooks/useToolbarPrimaryAction'
import type { JournalChatTarget } from '../../lib/journalEvent'
import type { ReactNode } from 'react'

type OpenAgentChat = (prompt: string, options?: { send?: boolean }) => void

type PageProps = {
  teamId: string | undefined
  currentUserId: string
  onOpenAgentChat?: OpenAgentChat
}

// The page views read whether their tab is in front; inside Settings it always is.
const SETTINGS_TAB = { tabId: 'settings', refreshKey: 0, pollTick: 0, isActive: true }
const noop = () => {}

/**
 * A workspace team page hosted in Settings: the header, and the one controls
 * row the page portals its filters and actions into — the same slots and
 * primary action the workspace toolbar offers it, so the page itself is reused
 * unchanged.
 */
export function SettingsPageFrame({
  title,
  subtitle,
  onBack,
  searchable = true,
  filter,
  onFilterChange,
  count,
  searchLabel,
  searchPlaceholder,
  centered = false,
  inset = !centered,
  children,
}: {
  title: string
  subtitle?: string
  onBack?: () => void
  /** Hide the search where there is nothing to filter, such as a form. */
  searchable?: boolean
  filter: string
  onFilterChange: (filter: string) => void
  /** Left out where it would count something the page does not show as a list. */
  count?: number
  /** What the search searches, when that is not plain from the page. */
  searchLabel?: string
  searchPlaceholder?: string
  /** Line the header up with content that sits in a centred column (Computers). */
  centered?: boolean
  /**
   * Indent the content to the title's edge. Off where the content brings its own
   * gutter: a selectable table's checkbox column already lines its text up.
   */
  inset?: boolean
  children: ReactNode
}) {
  const [left, setLeft] = useState<HTMLElement | null>(null)
  const [right, setRight] = useState<HTMLElement | null>(null)
  const [primaryAction, setPrimaryAction] = useState<ToolbarPrimaryAction | null>(null)
  const slots = useMemo(() => ({ left, right, setOccupied: noop }), [left, right])

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
      {/* Linear's list pages: a large title with its actions on the right, then
          the page's filters, all sharing the content's side padding. */}
      <div
        className={clsx(
          'w-full flex-shrink-0 pb-3 pt-10',
          centered ? 'mx-auto max-w-5xl px-5 lg:box-content lg:px-8' : 'px-6 lg:px-10',
        )}
      >
        {onBack && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2.5 mb-2 text-tertiary"
            onClick={onBack}
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.8} />
            {t('Back')}
          </Button>
        )}
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0">
            <h1 className="truncate text-[24px] font-medium leading-8 tracking-[-0.01em] text-main">
              {title}
            </h1>
            {subtitle && (
              <p className="mt-1 text-[13px] leading-relaxed text-tertiary">{subtitle}</p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2 pt-0.5">
            <div ref={setRight} className="flex items-center gap-2 empty:hidden" />
            {primaryAction && (
              <Button
                size="sm"
                type="button"
                disabled={primaryAction.disabled}
                onClick={primaryAction.onClick}
              >
                <UiIcon size={16} icon={PlusIcon} className="h-4 w-4" />
                {primaryAction.label}
              </Button>
            )}
          </div>
        </div>
        {/* Shown only while something is in it: a page with no search and no filters has none. */}
        <div className="mt-6 hidden min-h-8 items-center gap-2 has-[>:not(:empty)]:flex">
          {searchable && (
            <SearchBox
              filter={filter}
              onFilterChange={onFilterChange}
              count={count}
              label={searchLabel}
              placeholder={searchPlaceholder}
            />
          )}
          <div ref={setLeft} className="flex min-w-0 items-center gap-1 empty:hidden" />
        </div>
      </div>
      <WorkspaceTabContext.Provider value={SETTINGS_TAB}>
        <ToolbarPrimaryActionContext.Provider value={setPrimaryAction}>
          <ToolbarSlotsContext.Provider value={slots}>
            <div className={clsx('flex min-h-0 flex-1 flex-col', inset && 'px-4 lg:px-8')}>
              {children}
            </div>
          </ToolbarSlotsContext.Provider>
        </ToolbarPrimaryActionContext.Provider>
      </WorkspaceTabContext.Provider>
    </div>
  )
}

export function NoTeam() {
  return (
    <div className="max-w-[640px] mx-auto py-10 px-8 text-[13px] text-tertiary">
      {t('No workspace selected.')}
    </div>
  )
}

export function SkillsSection({
  teamId,
  currentUserId,
  onOpenAgentChat,
  initialFilter = '',
}: PageProps & { initialFilter?: string }) {
  const [filter, setFilter] = useState(initialFilter)
  const [count, setCount] = useState(0)

  if (!teamId) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('Skills')}
      subtitle={t('Reusable know-how your Bots load when a task calls for it.')}
      filter={filter}
      onFilterChange={setFilter}
      count={count}
    >
      <TeamSkillsView
        teamId={teamId}
        currentUserId={currentUserId}
        refreshKey={0}
        filter={filter}
        onCount={setCount}
        onOpenAgentChat={onOpenAgentChat}
      />
    </SettingsPageFrame>
  )
}

export function MemoriesSection({ teamId, onOpenAgentChat }: Omit<PageProps, 'currentUserId'>) {
  const [filter, setFilter] = useState('')
  const [count, setCount] = useState(0)

  if (!teamId) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('Memories')}
      subtitle={t('What your Bots remember about this team between conversations.')}
      filter={filter}
      onFilterChange={setFilter}
      count={count}
    >
      <AgentMemoriesView
        teamId={teamId}
        filter={filter}
        refreshKey={0}
        onCount={setCount}
        onOpenAgentChat={onOpenAgentChat}
      />
    </SettingsPageFrame>
  )
}

export function MembersSection({ teamId, currentUserId }: Omit<PageProps, 'onOpenAgentChat'>) {
  const [filter, setFilter] = useState('')
  const [count, setCount] = useState(0)

  if (!teamId) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('Members')}
      subtitle={t('Invite teammates and review workspace access')}
      filter={filter}
      onFilterChange={setFilter}
      count={count}
    >
      <TeamMembersView
        teamId={teamId}
        currentUserId={currentUserId}
        refreshKey={0}
        filter={filter}
        onCount={setCount}
      />
    </SettingsPageFrame>
  )
}

export function AuditSection({
  teamId,
  onOpenConversation,
}: {
  teamId: string | undefined
  onOpenConversation?: (sessionId: string, locate?: JournalChatTarget) => void
}) {
  const [filter, setFilter] = useState('')
  const [count, setCount] = useState(0)

  if (!teamId) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('Audit log')}
      inset={false}
      subtitle={t('Every conversation and change in this team, for review and compliance export.')}
      filter={filter}
      onFilterChange={setFilter}
      count={count}
    >
      <AuditLogView
        teamId={teamId}
        refreshKey={0}
        filter={filter}
        onCount={setCount}
        onOpenConversation={onOpenConversation}
      />
    </SettingsPageFrame>
  )
}

export function ArchivedChatsSection({
  teamId,
  onOpenConversation,
}: {
  teamId: string | undefined
  onOpenConversation: (sessionId: string) => void
}) {
  const [filter, setFilter] = useState('')
  const [count, setCount] = useState(0)

  if (!teamId) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('Archived')}
      subtitle={t('Your Bots and tasks in this team that you archived or that sat idle for a week')}
      filter={filter}
      onFilterChange={setFilter}
      count={count}
    >
      <ArchivedChatsView
        teamId={teamId}
        filter={filter}
        refreshKey={0}
        onCount={setCount}
        onOpenConversation={onOpenConversation}
      />
    </SettingsPageFrame>
  )
}
