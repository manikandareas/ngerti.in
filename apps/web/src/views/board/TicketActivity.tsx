import clsx from 'clsx'
import { ArrowUp, Bot } from 'lucide-react'
import { memo, useEffect, useMemo, useRef, useState } from 'react'

import { MessageResponse } from '../../components/agent/MessageResponse'
import { LoadingText } from '../../components/agent/panel/partChrome'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { comboText } from '../../lib/platform'

import { AvatarCircle, BotFace, CategoryIcon } from './icons'
import { awaitingBots, formatShortDate, nextAwaitingExpiryMs } from './types'

import type {
  BoardBotOption,
  BoardColumnItem,
  BoardCommentItem,
  BoardCommentMention,
  BoardMemberOption,
} from './types'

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

type MentionOption = BoardCommentMention & { sub: string }

/** Isolated composer so typing never re-renders the comment list or mermaid diagrams above it. */
function CommentComposer({
  teamBoard,
  bots,
  members,
  busy,
  onComment,
}: {
  teamBoard: boolean
  bots: BoardBotOption[]
  members: BoardMemberOption[]
  busy: boolean
  onComment: (body: string, mentions: BoardCommentMention[], done: () => void) => void
}) {
  const [draft, setDraft] = useState('')
  const [mentions, setMentions] = useState<BoardCommentMention[]>([])
  const [highlight, setHighlight] = useState(0)
  const [dismissedAt, setDismissedAt] = useState<string | null>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const listboxRef = useRef<HTMLDivElement>(null)

  const mentionOptions = useMemo<MentionOption[] | null>(() => {
    if (dismissedAt === draft) return null
    const match = /(?:^|\s)@([a-zA-Z0-9._-]*)$/.exec(draft)

    if (!match) return null
    const q = (match[1] ?? '').toLowerCase()
    const items: MentionOption[] = [
      ...bots.map((b) => ({
        type: 'bot' as const,
        id: b.id,
        label: b.name,
        sub: b.runtime_label ?? t('Bot'),
      })),
      ...(teamBoard
        ? members.map((m) => ({ type: 'user' as const, id: m.id, label: m.name, sub: m.email }))
        : []),
    ].filter((opt) => opt.label.toLowerCase().includes(q))

    return items.length ? items : null
  }, [draft, dismissedAt, bots, members, teamBoard])

  useEffect(() => {
    if (!mentionOptions) return
    const activeEl = listboxRef.current?.children[highlight] as HTMLElement | undefined

    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [highlight, mentionOptions])

  function insertMention(opt: MentionOption) {
    const nextDraft = draft.replace(/@[a-zA-Z0-9._-]*$/, `@${opt.label} `)

    setDraft(nextDraft)
    setDismissedAt(nextDraft)
    setMentions((prev) =>
      prev.some((m) => m.type === opt.type && m.id === opt.id)
        ? prev
        : [...prev, { type: opt.type, id: opt.id, label: opt.label }],
    )
    setHighlight(0)
    inputRef.current?.focus()
  }

  function submit() {
    const body = draft.trim()

    if (!body || busy) return
    onComment(
      body,
      mentions.filter((m) => body.includes(`@${m.label}`)),
      () => {
        setDraft('')
        setMentions([])
        setDismissedAt(null)
      },
    )
  }

  return (
    <div className="relative mt-5 rounded-xl border border-line-control/60 bg-surface-raised px-4 pb-3 pt-3 transition-colors focus-within:border-line-active/60">
      {mentionOptions && (
        <div
          ref={listboxRef}
          role="listbox"
          className="t-dropdown is-open absolute bottom-full left-0 z-30 mb-2 max-h-60 w-72 overflow-y-auto rounded-lg border border-line-control/60 bg-main p-1 shadow-[0_10px_28px_-6px_rgba(0,0,0,0.6)]"
        >
          {mentionOptions.map((opt, index) => (
            <button
              key={`${opt.type}:${opt.id}`}
              type="button"
              role="option"
              aria-selected={index === highlight}
              onMouseEnter={() => setHighlight(index)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertMention(opt)}
              className={clsx(
                'flex min-h-8 w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left text-[13px] text-main outline-none',
                index === highlight && 'bg-state-selected',
              )}
            >
              {opt.type === 'bot' ? (
                <BotFace id={opt.id} name={opt.label} bots={bots} size="xs" />
              ) : (
                <AvatarCircle name={opt.label} seed={opt.id} size="xs" />
              )}
              <span className="min-w-0 flex-1 truncate">{opt.label}</span>
              <span className="max-w-[45%] truncate text-[11.5px] text-tertiary">{opt.sub}</span>
            </button>
          ))}
        </div>
      )}

      <textarea
        ref={inputRef}
        value={draft}
        disabled={busy}
        maxLength={8000}
        rows={3}
        onChange={(e) => {
          setDraft(e.target.value)
          setDismissedAt(null)
          setHighlight(0)
        }}
        onBlur={() => setDismissedAt(draft)}
        onKeyDown={(e) => {
          if (mentionOptions) {
            const pick = mentionOptions[highlight]

            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              setDismissedAt(draft)

              return
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const step = e.key === 'ArrowDown' ? 1 : -1

              setHighlight((h) => (h + step + mentionOptions.length) % mentionOptions.length)

              return
            }
            if ((e.key === 'Enter' || e.key === 'Tab') && pick) {
              e.preventDefault()
              insertMention(pick)

              return
            }
          }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            submit()
          }
        }}
        placeholder={
          teamBoard
            ? t('Leave a comment… @ to mention a teammate or Bot')
            : t('Leave a note… @ to ask a Bot')
        }
        className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-primary outline-none focus-visible:shadow-none placeholder:text-tertiary"
      />
      <div className="flex items-center justify-end gap-2">
        <span className="text-[11px] text-tertiary">
          {t('{combo} to send', { combo: comboText('mod+enter') })}
        </span>
        <Button
          size="icon-sm"
          variant="primary"
          disabled={busy || !draft.trim()}
          onClick={submit}
          aria-label={t('Send comment')}
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  )
}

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
