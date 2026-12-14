// Redesign: a task's audit journal on the Audit Log page, read as the production panel reads it.
import { useQuery } from '@tanstack/react-query'
import { clsx } from 'clsx'
import {
  AlertTriangle,
  Loader2,
  MessageSquare,
  RefreshCw,
  ScrollText,
  ShieldCheck,
} from 'lucide-react'
import { useEffect, useRef } from 'react'

import { api } from '../../api'
import { JournalIntegrityBadge } from '../../components/agent/JournalEventBody'
import { JournalTimeline } from '../../components/agent/JournalTimeline'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { Button } from '../../components/ui/button'

import { DetailPanel, Fact, Facts, Notice, PanelAction, PanelHero, tag } from './DetailPanel'
import { Empty, Section } from './rows'
import { fromNow } from './rowLabels'

import type { AgentJournalResponse } from '../../api'
import type { JournalChatTarget } from '../../lib/journalEvent'
import type { SelectedJournal } from '../../views/audit/shared'
import type { UseQueryResult } from '@tanstack/react-query'
import type { ReactNode, RefObject } from 'react'

/** Scrolls to the entry the page opened the journal at, and flashes it. */
function useFocus(
  list: RefObject<HTMLElement | null>,
  target: JournalChatTarget | null,
  ready: boolean,
) {
  useEffect(() => {
    let key: string | undefined

    if (target?.toolCallId) key = `[data-anchor-tool="${CSS.escape(target.toolCallId)}"]`
    else if (target?.messageId) key = `[data-anchor-message="${CSS.escape(target.messageId)}"]`
    const entry = key && ready ? list.current?.querySelector<HTMLElement>(key) : null

    if (!entry) return
    entry.scrollIntoView({ behavior: 'smooth', block: 'center' })
    entry.classList.add('bg-state-selected')
    const timer = window.setTimeout(() => entry.classList.remove('bg-state-selected'), 1600)

    return () => window.clearTimeout(timer)
  }, [list, target, ready])
}

type Integrity = NonNullable<AgentJournalResponse['integrity']>

/** What the chain check found wrong, if anything: a broken chain, or copies changed since. */
function IntegrityNotices({ integrity }: { integrity: Integrity }) {
  const diverged = integrity.contentDivergenceCount ?? 0

  if (!integrity.chainOk)
    return (
      <Notice icon={<AlertTriangle />}>
        Chain verification failed ({integrity.violationCount}{' '}
        {integrity.violationCount === 1 ? 'violation' : 'violations'}): these records can no longer
        be trusted as written. First: {integrity.violations[0]?.message ?? 'unknown'}
      </Notice>
    )
  if (diverged === 0) return null

  return (
    <Notice icon={<AlertTriangle />}>
      {diverged === 1 ? '1 item no longer matches' : `${String(diverged)} items no longer match`}{' '}
      its chained hash: the copy shown was changed after journaling. They are marked ⚠.
    </Notice>
  )
}

function ChainSection({ integrity }: { integrity: Integrity }) {
  return (
    <Section id="chain" title="Chain">
      <Facts>
        <Fact label="Head" mono>
          {integrity.headHash?.slice(0, 12) ?? '—'}
        </Fact>
        <Fact label="External anchor">
          {integrity.lastAnchorAt
            ? new Date(integrity.lastAnchorAt).toLocaleString()
            : 'Not anchored yet'}
        </Fact>
      </Facts>
    </Section>
  )
}

function TimelineSection({
  journal,
  focusTarget,
  onLocate,
}: {
  journal: UseQueryResult<AgentJournalResponse>
  focusTarget: JournalChatTarget | null
  onLocate?: (target: JournalChatTarget) => void
}) {
  const list = useRef<HTMLDivElement>(null)
  const events = journal.data?.events ?? []
  const integrity = journal.data?.integrity
  let state: ReactNode = null

  if (journal.isPending)
    state = <Empty compact icon={<Loader2 className="animate-spin" />} title="Loading journal…" />
  else if (journal.isError)
    state = (
      <Empty
        compact
        icon={<AlertTriangle />}
        title="Could not load journal"
        note="Refresh to try again."
      />
    )
  else if (events.length === 0)
    state = (
      <Empty
        compact
        icon={<ScrollText />}
        title="No events yet"
        note="They appear here as the task works."
      />
    )
  useFocus(list, focusTarget, journal.isSuccess)

  return (
    <Section id="timeline" title="Timeline" count={events.length}>
      {state ?? (
        <div ref={list} className="selectable px-3 py-2.5">
          <JournalTimeline
            events={events}
            sealedThrough={integrity?.sealedThrough ?? 0}
            truncated={integrity?.truncated === true}
            onLocateInChat={onLocate}
          />
          {integrity?.truncated && (
            <p className="pt-2 text-center text-[11px] text-tertiary">
              Showing the first {events.length} of {integrity.eventCount} events.
            </p>
          )}
        </div>
      )}
    </Section>
  )
}

export function JournalPanel({
  teamId,
  selected,
  onClose,
  onOpenConversation,
}: {
  teamId: string
  selected: SelectedJournal
  onClose: () => void
  onOpenConversation?: (sessionId: string, locate?: JournalChatTarget) => void
}) {
  const { sessionId, focusTarget } = selected
  const journal = useQuery({
    queryKey: ['conversation-journal', teamId, sessionId],
    queryFn: () => api.agentGetJournal(sessionId, teamId),
  })
  const task = useAgentSessions(teamId).data?.find((row) => row.sessionId === sessionId)
  const integrity = journal.data?.integrity

  return (
    <DetailPanel
      label="Audit journal"
      kind="Audit journal"
      onClose={onClose}
      actions={
        <PanelAction
          label="Refresh"
          icon={<RefreshCw className={clsx(journal.isFetching && 'animate-spin')} />}
          disabled={journal.isFetching}
          onClick={() => void journal.refetch()}
        />
      }
      footer={
        onOpenConversation && (
          <Button
            variant="primary"
            onClick={() => onOpenConversation(sessionId)}
            className="h-8 w-full gap-1.5 text-[13px]"
          >
            <MessageSquare className="size-3.5" />
            View task
          </Button>
        )
      }
    >
      <PanelHero
        icon={<ShieldCheck />}
        title={task?.title ?? 'Task'}
        note={integrity ? `${String(integrity.eventCount)} events, hash-chained` : 'Loading…'}
      >
        {integrity && <JournalIntegrityBadge level={integrity.level} />}
        {integrity?.lastAnchorAt && (
          <span className={tag}>Anchored {fromNow(integrity.lastAnchorAt)}</span>
        )}
      </PanelHero>
      <div className="ssr-stack flex flex-col">
        {integrity && <IntegrityNotices integrity={integrity} />}
        <TimelineSection
          journal={journal}
          focusTarget={focusTarget}
          onLocate={onOpenConversation && ((target) => onOpenConversation(sessionId, target))}
        />
        {integrity && <ChainSection integrity={integrity} />}
      </div>
    </DetailPanel>
  )
}
