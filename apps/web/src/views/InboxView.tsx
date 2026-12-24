import { Inbox } from 'lucide-react'
import { useEffect, useState } from 'react'

import { useCloudInbox } from '../api/cloud'
import { getsCodeUpdates, watchStamp } from '../app/workspace/code/codeNotices'
import { CloudInboxItem } from '../components/cloud/CloudRoutines'
import { noticeReason } from '../components/cloud/format'
import { EmptyState } from '../components/EmptyState'
import { useAgentSessions } from '../components/sidebar/agentSessions'
import { toast } from '../components/ui/toast'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { t } from '../i18n'
import { useAgentUnreadSessions } from '../lib/agentUnreadSessions'

import { ChannelMentions } from './inbox/ChannelMentions'
import { DecisionCard } from './inbox/DecisionCard'
import { snoozeQuestion } from './inbox/dismissQuestion'
import { inboxSource, openQuestion } from './inbox/inboxItems'
import { selectInboxQuestion, useInboxSelection } from './inbox/inboxSelection'
import { openListed } from './inbox/openListed'
import { QuestionRail, QuestionSource, SnoozedRail } from './inbox/QuestionRail'
import { useChannelMentions } from './inbox/useChannelMentions'
import { replyInInbox } from './inbox/useInbox'
import { useInboxQuestions } from './inbox/useInboxQuestions'
import { WebsiteCard } from './website/WebsiteCard'

import type { AgentConversation } from '../api'
import type { InboxQuestion } from './inbox/inboxItems'
import type { InboxReply } from './inbox/useInbox'

type Props = {
  teamId: string
  query: string
  refreshKey: number
  onCount?: (n: number) => void
  onLoading?: (loading: boolean) => void
  onOpenConversation: (sessionId: string) => void
  /** Opens a link in a question's text, as the conversation does. */
  onOpenLink: (href: string, beside: boolean) => boolean
}

function matches(needle: string, values: (string | null | undefined)[]) {
  return !needle || values.some((value) => value?.toLowerCase().includes(needle))
}

/** What the Inbox lists for a search, and how many there are without one. */
function useInboxContent({
  teamId,
  query,
  refreshKey,
}: Pick<Props, 'teamId' | 'query' | 'refreshKey'>) {
  const all = useInboxQuestions(teamId, refreshKey)
  const snoozed = useInboxQuestions(teamId, refreshKey, true) ?? []
  // An invite is only announced, never listed.
  const mentions = useChannelMentions(teamId)?.filter((mention) => !mention.invited) ?? []
  const tasks = useAgentSessions(teamId, false).data
  const unread = useAgentUnreadSessions()
  const updates =
    tasks?.filter(
      (task) =>
        getsCodeUpdates(task) &&
        !task.inputRequests?.length &&
        (unread.has(task.sessionId) || watchStamp(task)),
    ) ?? []
  const cloud = useCloudInbox(teamId)
  const questions = all ?? []
  const needle = query.trim().toLowerCase()

  return {
    loading: all === null,
    needle,
    snoozed,
    rows: questions.filter(({ conversation, request }) =>
      matches(needle, [request.question, request.body, conversation.title]),
    ),
    mentions: mentions.filter((row) => matches(needle, [row.title, row.text, row.sender?.name])),
    updates: updates.filter((task) => matches(needle, [task.title || t('Untitled task')])),
    paused: cloud.filter((row) => matches(needle, [row.name, row.ref, noticeReason(row.reason)])),
    count: questions.length + mentions.length + updates.length + cloud.length,
  }
}

/** A field has the caret, or an open menu takes the arrows. */
function usesArrows(target: HTMLElement | null) {
  if (!target) return false

  return (
    target.closest('[role="combobox"],[role="listbox"],[role="menu"],[role="dialog"]') !== null ||
    target.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)
  )
}

/** ↑ and ↓ open the question above or below, unless a field has the caret. */
function useQuestionKeys(teamId: string, active: boolean, rows: InboxQuestion[], at: number) {
  useEffect(() => {
    if (!active) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey
      )
        return
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      if (usesArrows(event.target as HTMLElement | null)) return
      const index = at + (event.key === 'ArrowDown' ? 1 : -1)
      const next = index >= 0 ? rows.at(index) : undefined

      if (!next) return
      event.preventDefault()
      selectInboxQuestion(teamId, next.request.id)
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [teamId, active, rows, at])
}

/** Always mounted, so an expanded list stays expanded while it is empty. */
function CodeUpdates({
  updates,
  onOpen,
}: {
  updates: AgentConversation[]
  onOpen: Props['onOpenConversation']
}) {
  const [expandedUpdates, setExpandedUpdates] = useState(false)

  if (!updates.length) return null

  return (
    <section aria-label={t('Code updates')} className="shrink-0 px-2 py-3 text-[12.5px]">
      <h3 className="mb-1 px-2 text-xs font-medium text-tertiary">{t('Code updates')}</h3>
      {(expandedUpdates ? updates : updates.slice(0, 5)).map((task) => (
        <button
          type="button"
          key={task.sessionId}
          className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-state-hover"
          onClick={() => onOpen(task.sessionId)}
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-main">{task.title || t('Untitled task')}</span>
            <span className="block truncate text-tertiary">
              {watchStamp(task) ? t('Linked item updated') : t('Unread reply')}
            </span>
          </span>
          <span className="shrink-0 text-secondary">{t('Open in Code')}</span>
        </button>
      ))}
      {updates.length > 5 && (
        <button
          type="button"
          onClick={() => setExpandedUpdates(!expandedUpdates)}
          aria-expanded={expandedUpdates}
          className="rounded-md px-2 py-1 text-secondary hover:bg-state-hover"
        >
          {expandedUpdates ? t('Show less') : t('See all ({count})', { count: updates.length })}
        </button>
      )}
    </section>
  )
}

/**
 * Teammates asking to use the viewer's own computer and channel @mentions,
 * above one open question at a time, the one the sidebar's Inbox list opens.
 * Answering or dismissing it opens the next and wakes the agent that asked at once.
 * Snooze sets it aside until a time. ↑ ↓ move between them. Who asked opens from the question's source line, where the sidebar lists it.
 */
export function InboxView(props: Props) {
  const { teamId, onCount, onLoading, onOpenConversation } = props
  const { isActive } = useWorkspaceTab()
  const { loading, needle, snoozed, rows, mentions, updates, paused, count } =
    useInboxContent(props)
  const open = openQuestion(rows, useInboxSelection(teamId))
  const openId = open?.request.id
  const at = rows.findIndex((row) => row === open)

  // What opens stays open: a question listed later never takes its place.
  useEffect(() => {
    if (openId) selectInboxQuestion(teamId, openId)
  }, [teamId, openId])
  useEffect(() => onLoading?.(loading), [loading, onLoading])
  useEffect(() => onCount?.(count), [count, onCount])
  useQuestionKeys(teamId, isActive, rows, at)

  const move = (row: InboxQuestion | undefined) => {
    if (row) selectInboxQuestion(teamId, row.request.id)
  }
  const step = (row: InboxQuestion | undefined) => row && (() => move(row))
  // An answered or snoozed question leaves the list, and the one that takes its place opens.
  const leave = () => move(rows.at(at + 1) ?? rows.at(at - 1))

  const answer = ({ conversation, request }: InboxQuestion, reply: InboxReply) => {
    const dismissed = 'dismissed' in reply
    const expected = { category: request.category, version: request.updatedAt ?? request.askedAt }

    leave()
    replyInInbox(
      teamId,
      conversation.sessionId,
      request.id,
      'dismissed' in reply ? reply : { ...reply, expected },
      (reason) =>
        toast.error(
          dismissed ? t('Could not dismiss question') : t('Could not send your answer'),
          reason,
        ),
    )
  }

  const empty = !loading && [paused, rows, mentions, updates].every((list) => !list.length)

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {(rows.length > 0 || snoozed.length > 0) && (
        <aside className="w-[min(32%,280px)] min-w-[160px] shrink-0 overflow-y-auto border-r border-line-control/60 px-2.5 py-2">
          <QuestionRail rows={rows} openId={openId} onSelect={move} />
          <SnoozedRail
            rows={snoozed}
            onUnsnooze={(row) =>
              void snoozeQuestion(teamId, row.conversation.sessionId, row.request.id, null)
            }
          />
        </aside>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
        {paused.length > 0 && (
          <div className="space-y-2 p-4">
            {paused.map((item) => (
              <CloudInboxItem key={item.ref} item={item} onOpen={onOpenConversation} />
            ))}
          </div>
        )}
        <ChannelMentions
          mentions={mentions}
          onOpen={(sessionId) =>
            openListed(teamId, { sessionId, kind: 'channel' }, onOpenConversation)
          }
        />
        {empty && needle && (
          <p role="status" className="p-4 text-center text-sm text-tertiary">
            {t('No matches')}
          </p>
        )}
        {empty && !needle && (
          <EmptyState
            icon={Inbox}
            title={t("You're all caught up")}
            description={t(
              'When a Bot or task needs you to decide something, it shows up here. Answer it there and it leaves the Inbox.',
            )}
          />
        )}
        {open?.website && (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <WebsiteCard
              key={open.request.id}
              row={open.website}
              view="inbox"
              source={
                <QuestionSource
                  conversation={inboxSource(open)}
                  askedAt={open.request.askedAt}
                  onOpen={() => onOpenConversation(open.conversation.sessionId)}
                />
              }
            />
          </div>
        )}
        {open && !open.website && (
          <DecisionCard
            key={open.request.id}
            teamId={teamId}
            conversation={open.conversation}
            bot={open.bot}
            request={open.request}
            keys={isActive}
            previous={step(rows[at - 1])}
            next={step(rows[at + 1])}
            onAnswer={(reply) => answer(open, reply)}
            onSnooze={(until) => {
              leave()
              void snoozeQuestion(teamId, open.conversation.sessionId, open.request.id, until)
            }}
            onDismiss={(reason) => answer(open, { dismissed: true, reason: reason || undefined })}
            onOpenSource={(source) => openListed(teamId, source, onOpenConversation)}
            onOpenLink={props.onOpenLink}
          />
        )}
        <CodeUpdates updates={updates} onOpen={onOpenConversation} />
      </div>
    </div>
  )
}
