import { Inbox } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import { getsCodeUpdates, watchStamp } from '../app/workspace/code/codeNotices'
import { EmptyState } from '../components/EmptyState'
import { useAgentSessions } from '../components/sidebar/agentSessions'
import { toast } from '../components/ui/toast'
import { useWorkspaceTab } from '../hooks/useWorkspaceTab'
import { t } from '../i18n'
import { useAgentUnreadSessions } from '../lib/agentUnreadSessions'

import { ChannelMentions } from './inbox/ChannelMentions'
import { DecisionCard } from './inbox/DecisionCard'
import { snoozeQuestion } from './inbox/dismissQuestion'
import { openQuestion } from './inbox/inboxItems'
import { selectInboxQuestion, useInboxSelection } from './inbox/inboxSelection'
import { openListed } from './inbox/openListed'
import { QuestionRail, QuestionSource, SnoozedRail } from './inbox/QuestionRail'
import { useChannelMentions } from './inbox/useChannelMentions'
import { replyInInbox } from './inbox/useInbox'
import { useInboxQuestions } from './inbox/useInboxQuestions'
import { WebsiteCard } from './website/WebsiteCard'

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

/**
 * Teammates asking to use the viewer's own computer and channel @mentions,
 * above one open question at a time, the one the sidebar's Inbox list opens.
 * Answering or dismissing it opens the next and wakes the agent that asked at once.
 * Snooze sets it aside until a time. ↑ ↓ move between them. Who asked opens from the question's source line, where the sidebar lists it.
 */
export function InboxView({
  teamId,
  query,
  refreshKey,
  onCount,
  onLoading,
  onOpenConversation,
  onOpenLink,
}: Props) {
  const { isActive } = useWorkspaceTab()
  const all = useInboxQuestions(teamId, refreshKey)
  const snoozed = useInboxQuestions(teamId, refreshKey, true)
  const selected = useInboxSelection(teamId)
  // An invite is only announced, never listed.
  const allMentions = useChannelMentions(teamId)?.filter((mention) => !mention.invited) ?? []
  const needle = query.trim().toLowerCase()
  const mentions = allMentions.filter(
    ({ title, text, sender }) =>
      !needle || [title, text, sender?.name].some((value) => value?.toLowerCase().includes(needle)),
  )
  const [expandedUpdates, setExpandedUpdates] = useState(false)
  const tasks = useAgentSessions(teamId, false).data
  const unread = useAgentUnreadSessions()
  const allUpdates =
    tasks?.filter(
      (task) =>
        getsCodeUpdates(task) &&
        !task.inputRequests?.length &&
        (unread.has(task.sessionId) || watchStamp(task)),
    ) ?? []
  const updates = allUpdates.filter(
    (task) => !needle || (task.title || t('Untitled task')).toLowerCase().includes(needle),
  )
  const count = (all?.length ?? 0) + allMentions.length + allUpdates.length
  const rows = all?.filter(
    ({ conversation, request }) =>
      !needle ||
      [request.question, request.body, conversation.title].some((text) =>
        text?.toLowerCase().includes(needle),
      ),
  )
  const open = rows ? openQuestion(rows, selected) : undefined
  const openId = open?.request.id
  const at = open && rows ? rows.indexOf(open) : -1

  // What opens stays open: a question listed later never takes its place.
  useEffect(() => {
    if (openId) selectInboxQuestion(teamId, openId)
  }, [teamId, openId])
  useEffect(() => onLoading?.(all === null), [all, onLoading])
  useEffect(() => onCount?.(count), [count, onCount])

  const move = useCallback(
    (row: InboxQuestion | undefined) => {
      if (row) selectInboxQuestion(teamId, row.request.id)
    },
    [teamId],
  )

  // ↑ and ↓ open the question above or below, unless a field has the caret.
  useEffect(() => {
    if (!isActive || !rows) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null

      if (
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        event.shiftKey
      )
        return
      if (target?.closest('[role="combobox"],[role="listbox"],[role="menu"],[role="dialog"]'))
        return
      if (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName ?? ''))
        return
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      const index = at + (event.key === 'ArrowDown' ? 1 : -1)
      const next = index >= 0 ? rows.at(index) : undefined

      if (!next) return
      event.preventDefault()
      move(next)
    }

    window.addEventListener('keydown', onKeyDown)

    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isActive, rows, at, move])

  const answer = (row: InboxQuestion, reply: InboxReply) => {
    // The answered question leaves the list, and the one that takes its place opens.
    const dismissed = 'dismissed' in reply

    move(rows?.at(at + 1) ?? rows?.at(at - 1))
    replyInInbox(
      teamId,
      row.conversation.sessionId,
      row.request.id,
      'dismissed' in reply
        ? reply
        : {
            ...reply,
            expected: {
              category: row.request.category,
              version: row.request.updatedAt ?? row.request.askedAt,
            },
          },
      (reason) =>
        toast.error(
          dismissed ? t('Could not dismiss question') : t('Could not send your answer'),
          reason,
        ),
    )
  }

  const empty = rows?.length === 0 && mentions.length === 0 && updates.length === 0

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      {((rows?.length ?? 0) > 0 || (snoozed?.length ?? 0) > 0) && (
        <aside className="w-[min(32%,280px)] min-w-[160px] shrink-0 overflow-y-auto border-r border-line-control/60 px-2.5 py-2">
          <QuestionRail rows={rows ?? []} openId={openId} onSelect={move} />
          <SnoozedRail
            rows={snoozed ?? []}
            onUnsnooze={(row) =>
              void snoozeQuestion(teamId, row.conversation.sessionId, row.request.id, null)
            }
          />
        </aside>
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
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
        {open?.website ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <WebsiteCard
              key={open.request.id}
              row={open.website}
              view="inbox"
              source={
                <QuestionSource
                  conversation={open.bot ?? open.conversation}
                  askedAt={open.request.askedAt}
                  onOpen={() => onOpenConversation(open.conversation.sessionId)}
                />
              }
            />
          </div>
        ) : (
          open && (
            <DecisionCard
              key={open.request.id}
              teamId={teamId}
              conversation={open.conversation}
              bot={open.bot}
              request={open.request}
              keys={isActive}
              previous={at > 0 ? () => move(rows?.[at - 1]) : undefined}
              next={rows?.[at + 1] ? () => move(rows[at + 1]) : undefined}
              onAnswer={(reply) => answer(open, reply)}
              onSnooze={(until) => {
                // The snoozed question leaves the list, and its neighbour opens, as after an answer.
                move(rows?.at(at + 1) ?? rows?.at(at - 1))
                void snoozeQuestion(teamId, open.conversation.sessionId, open.request.id, until)
              }}
              onDismiss={(reason) => answer(open, { dismissed: true, reason: reason || undefined })}
              onOpenSource={(source) => openListed(teamId, source, onOpenConversation)}
              onOpenLink={onOpenLink}
            />
          )
        )}
        {updates.length > 0 && (
          <section aria-label={t('Code updates')} className="shrink-0 px-2 py-3 text-[12.5px]">
            <h3 className="mb-1 px-2 text-xs font-medium text-tertiary">{t('Code updates')}</h3>
            {(expandedUpdates ? updates : updates.slice(0, 5)).map((task) => (
              <button
                type="button"
                key={task.sessionId}
                className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-state-hover"
                onClick={() => onOpenConversation(task.sessionId)}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-main">
                    {task.title || t('Untitled task')}
                  </span>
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
                {expandedUpdates
                  ? t('Show less')
                  : t('See all ({count})', { count: updates.length })}
              </button>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
