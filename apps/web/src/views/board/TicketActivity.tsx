import clsx from 'clsx'
import { Bot } from 'lucide-react'
import { memo, useEffect, useMemo, useState } from 'react'
import { MessageResponse } from '../../components/agent/MessageResponse'
import { LoadingText } from '../../components/agent/panel/partChrome'
import { t } from '../../i18n'
import { AvatarCircle, BotFace, CategoryIcon } from './icons'
import { awaitingBots, formatShortDate, nextAwaitingExpiryMs } from './types'
import type {
  BoardBotOption,
  BoardColumnItem,
  BoardCommentItem,
  BoardCommentMention,
  BoardMemberOption,
} from './types'

import { CommentComposer } from './CommentComposer'

// Mentions are bold in prose markdown, preserving code fences and inline code untouched.
function markMentions(body: string, mentions: BoardCommentMention[]): string {
  if (!mentions.length) return body
  // Longest-first avoids `@Bot` matching a prefix of `@Bot Pro`.
  const labels = [...new Set(mentions.map((m) => m.label))].sort((a, b) => b.length - a.length)
  const escaped = labels
    .map((label) => `@${label}`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')
  const mentionPattern = new RegExp(`(?<!\\*\\*)(${escaped})(?!\\*\\*)`, 'g')

  return body
    .split(/(```[\s\S]*?```|`[^`\n]+`)/g)
    .map((segment, index) =>
      index % 2 === 1 ? segment : segment.replace(mentionPattern, '**$1**'),
    )
    .join('')
}

// Comments sit in a narrow card: headings keep the body size and only gain weight.
const COMMENT_MARKDOWN =
  'selectable mt-2 text-[14px] text-primary [&_h1]:!my-2 [&_h1]:!text-[14px] [&_h2]:!my-2 [&_h2]:!text-[14px] [&_h3]:!my-2 [&_h3]:!text-[14px] [&_h4]:!text-[14px] [&_p]:!my-2'

/** A status change shows the column's icon, like the board; anything else the author. */
function ActivityIcon({ entry, columns }: { entry: BoardCommentItem; columns: BoardColumnItem[] }) {
  const movedMatch = /moved to (.+?)(?: \(|$)/.exec(entry.body)
  const moved = movedMatch ? columns.find((c) => c.name === movedMatch[1]) : undefined

  if (moved) return <CategoryIcon category={moved.category} />

  return <AvatarCircle name={entry.author_name} seed={entry.author_id} size="xs" />
}

const CommentCard = memo(function CommentCard({
  entry,
  bots,
}: {
  entry: BoardCommentItem
  bots: BoardBotOption[]
}) {
  const markdown = useMemo(
    () => markMentions(entry.body, entry.mentions),
    [entry.body, entry.mentions],
  )

  return (
    <li className="!my-4 rounded-xl border border-line-control/60 bg-surface-raised px-4 py-3">
      <div className="flex items-center gap-2 text-[13px]">
        {entry.author_type === 'bot' ? (
          <BotFace id={entry.author_id} name={entry.author_name} bots={bots} size="sm" />
        ) : (
          <AvatarCircle name={entry.author_name} seed={entry.author_id} size="sm" />
        )}
        <span className="font-medium text-primary">{entry.author_name}</span>
        {entry.author_type === 'bot' && (
          <Bot className="h-3 w-3 text-tertiary" aria-label={t('Bot')} />
        )}
        <span className="text-tertiary">{formatShortDate(entry.created_at)}</span>
      </div>
      <MessageResponse diagrams className={COMMENT_MARKDOWN}>
        {markdown}
      </MessageResponse>
    </li>
  )
})

/** The ticket's history: system activity as quiet lines, comments as cards, then the composer. */
export function TicketActivity({
  comments,
  teamBoard,
  columns,
  bots,
  members,
  busy,
  onComment,
}: {
  comments: BoardCommentItem[]
  teamBoard: boolean
  columns: BoardColumnItem[]
  bots: BoardBotOption[]
  members: BoardMemberOption[]
  busy: boolean
  onComment: (body: string, mentions: BoardCommentMention[], done: () => void) => void
}) {
  const [clock, setClock] = useState(() => Date.now())

  useEffect(() => {
    const remaining = nextAwaitingExpiryMs(comments, Date.now())

    if (remaining === null) return
    const timer = setTimeout(() => setClock(Date.now()), remaining + 250)

    return () => clearTimeout(timer)
  }, [comments, clock])

  const waiting = useMemo(() => awaitingBots(comments, clock), [comments, clock])

  return (
    <section className="mt-8 border-t border-line-control/60 pt-8">
      <h2 className="mb-5 text-[15px] font-semibold text-primary">{t('Activity')}</h2>

      <ol className="space-y-3">
        {comments.map((entry, index) => {
          if (entry.kind === 'comment')
            return <CommentCard key={entry.id} entry={entry} bots={bots} />
          // A rail joins this event to the next one when that is an event too.
          const joined = comments[index + 1]?.kind === 'activity'

          return (
            <li
              key={entry.id}
              className={clsx(
                'relative flex items-start gap-3 text-[13px] text-tertiary',
                joined &&
                  'before:absolute before:-bottom-3 before:left-[9.5px] before:top-6 before:w-px before:bg-line-control/70',
              )}
            >
              <span className="flex h-5 w-5 shrink-0 items-center justify-center">
                <ActivityIcon entry={entry} columns={columns} />
              </span>
              <span className="min-w-0 break-words leading-5">
                <span className="text-secondary">{entry.author_name}</span> {entry.body} ·{' '}
                {formatShortDate(entry.created_at)}
              </span>
            </li>
          )
        })}
        {waiting.map((m) => (
          <li
            key={m.id}
            role="status"
            className="flex items-center gap-2.5 rounded-xl border border-dashed border-line-control/70 px-4 py-2.5 text-[13px]"
          >
            <BotFace id={m.id} name={m.label} bots={bots} size="sm" />
            <span className="font-medium text-primary">{m.label}</span>
            <LoadingText className="text-tertiary">{t('Working on your request…')}</LoadingText>
          </li>
        ))}
      </ol>

      <CommentComposer
        teamBoard={teamBoard}
        bots={bots}
        members={members}
        busy={busy}
        onComment={onComment}
      />
    </section>
  )
}
