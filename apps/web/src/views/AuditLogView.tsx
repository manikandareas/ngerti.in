import { FileOutput as FileOutputIcon } from 'lucide-react'
// Standalone Audit log page: cross-conversation view of the
// tamper-evident agent journal plus resource mutation events. Answers the
// auditor's question — "who changed what, when" — without inventing
// conversations for direct UI/admin actions.
//
// Two tabs over the same filters:
//   Conversations — one row per conversation (actors, counts, integrity)
//   All events    — flat newest-first narrative stream
// Rows link back to their conversation; narrative rendering is shared with
// the in-chat journal panel (JournalEventBody / lib/journalEvent).

import { useCallback, useState } from 'react'
import { createPortal } from 'react-dom'

import { BulkActionBar } from '../components/BulkActionBar'
import { PageHeader } from '../components/PageHeader'
import { JournalPanel } from '../components/secondary-sidebar/JournalPanel'
import { SearchBox } from '../components/Toolbar'
import { useToolbarSlot } from '../hooks/useToolbarControls'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { t } from '../i18n'

import { AuditConversationsTable } from './audit/AuditConversationsTable'
import { AuditEventsStream } from './audit/AuditEventsStream'
import {
  AuditExportButton,
  AuditFilterControls,
  AuditRangeSelect,
} from './audit/AuditToolbarControls'
import { useAuditLogData } from './audit/useAuditLogData'
import { WebsiteActivityButton } from './website/WebsiteActivity'

import type { Range, Scope, SelectedJournal, Tab } from './audit/shared'
import type { JournalChatTarget } from '../lib/journalEvent'

type Props = {
  teamId: string
  refreshKey: number
  /** Toolbar search text — filters titles and user names client-side. */
  filter?: string
  onCount?: (n: number) => void
  onLoading?: (loading: boolean) => void
  /**
   * Explicitly open the conversation as a read-only viewer (docked agent
   * panel — no composer/approve/fork, own session or not). Audit
   * rows themselves open the journal panel — viewing the chat is a deliberate
   * action: the footer button, or clicking a journal entry (which additionally
   * scrolls the chat to that entry's message/tool card via `locate`).
   */
  onOpenConversation?: (sessionId: string, locate?: JournalChatTarget) => void
}

const EMPTY_SESSION_SELECTION = new Set<string>()

export function AuditLogView({
  teamId,
  refreshKey,
  filter,
  onCount,
  onLoading,
  onOpenConversation,
}: Props) {
  const [scope, setScope] = useState<Scope>('team')
  const [tab, setTab] = useState<Tab>('conversations')
  // Search text: the toolbar's `filter` drives it in the workspace shell; the
  // Settings overlay has no toolbar, so it falls back to its own search box.
  const [internalFilter, setInternalFilter] = useState('')
  const [mutationsOnly, setMutationsOnly] = useState(false)
  const [range, setRange] = useState<Range>('7d')
  const [sessionSelection, setSessionSelection] = useState<{
    teamId: string
    ids: Set<string>
  }>(() => ({ teamId, ids: new Set() }))
  const selectedSessionIds =
    sessionSelection.teamId === teamId ? sessionSelection.ids : EMPTY_SESSION_SELECTION
  const setSelectedSessionIds = useCallback(
    (ids: Set<string>) => setSessionSelection({ teamId, ids }),
    [teamId],
  )
  // Journal detail panel (the audit "open" action) — read-only, no side
  // effects; a row click must never fork or navigate into the chat.
  const [selected, setSelected] = useState<SelectedJournal | null>(null)
  const { isActive } = useWorkspaceTab()
  // The time range rides the toolbar’s left slot and
  // the compliance Export sits in the right slot. Gate on
  // isActive so a keep-alive'd background tab never leaks its controls.
  const filtersSlot = useToolbarSlot('left', isActive)
  const exportSlot = useToolbarSlot('right', isActive)

  // Workspace supplies a `filter`; the Settings overlay does not, so fall back
  // to the internal search box there.
  const searchText = filter ?? internalFilter
  const needle = searchText.trim().toLowerCase()
  const {
    conversations,
    events,
    conversationRows,
    eventRows,
    loadingMore,
    loadMore,
    exporting,
    exportComplianceRecords,
  } = useAuditLogData({
    scope,
    tab,
    teamId,
    mutationsOnly,
    range,
    refreshKey,
    needle,
    onCount,
    onLoading,
  })

  const filterControls = (
    <AuditFilterControls
      tab={tab}
      setTab={setTab}
      scope={scope}
      setScope={setScope}
      mutationsOnly={mutationsOnly}
      setMutationsOnly={setMutationsOnly}
      setSelectedSessionIds={setSelectedSessionIds}
    />
  )

  const rangeControl = (
    <AuditRangeSelect
      range={range}
      onChange={(next) => {
        setRange(next)
        setSelectedSessionIds(new Set())
      }}
    />
  )

  const exportControl = (
    <>
      <WebsiteActivityButton teamId={teamId} />
      <AuditExportButton exporting={exporting} onExport={() => void exportComplianceRecords()} />
    </>
  )

  return (
    <div data-journal-open={selected ? true : undefined} className="flex h-full min-h-0 flex-col">
      {filtersSlot ? createPortal(rangeControl, filtersSlot) : null}
      {exportSlot ? createPortal(exportControl, exportSlot) : null}
      {/* Selecting conversation rows raises the shared floating bar (same as
          Monitoring / the k8s lists); the toolbar Export stays "export the whole
          scope", the bar exports just the selection. */}
      <BulkActionBar
        count={selectedSessionIds.size}
        onClear={() => setSelectedSessionIds(new Set())}
        actions={[
          {
            key: 'export',
            label: t('Export selected'),
            icon: FileOutputIcon,
            disabled: exporting,
            onClick: () => exportComplianceRecords([...selectedSessionIds]),
          },
        ]}
      />
      {/* The Settings overlay hosts this view with no `filter` prop and no
          toolbar to publish into. Mirror the workspace's two rows there instead:
          a titled header, then a controls row (search + filters left, export
          right) — matching the Members section beside it. */}
      {filter === undefined && (
        <>
          <PageHeader
            title={t('Audit log')}
            subtitle={t('Review activity and resource changes across Bots and tasks')}
          />
          <div className="flex h-[42px] flex-shrink-0 items-center gap-2 border-b border-line-control/60 px-6">
            <SearchBox
              filter={internalFilter}
              onFilterChange={setInternalFilter}
              count={tab === 'conversations' ? conversationRows.length : eventRows.length}
            />
            <div className="mx-1 h-4 w-px bg-surface-sunken" />
            {rangeControl}
            <div className="flex-1" />
            {exportControl}
          </div>
        </>
      )}

      {filterControls}
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {tab === 'conversations' ? (
            <AuditConversationsTable
              conversations={conversations}
              conversationRows={conversationRows}
              selectedSessionIds={selectedSessionIds}
              setSelectedSessionIds={setSelectedSessionIds}
              setSelected={setSelected}
              needle={needle}
              mutationsOnly={mutationsOnly}
              loadingMore={loadingMore}
              loadMore={loadMore}
            />
          ) : (
            <AuditEventsStream
              events={events}
              eventRows={eventRows}
              setSelected={setSelected}
              needle={needle}
              mutationsOnly={mutationsOnly}
              loadingMore={loadingMore}
              loadMore={loadMore}
            />
          )}
        </div>
        {selected && (
          <JournalPanel
            teamId={teamId}
            selected={selected}
            onClose={() => setSelected(null)}
            onOpenConversation={onOpenConversation}
          />
        )}
      </div>
    </div>
  )
}
