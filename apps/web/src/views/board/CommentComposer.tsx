import clsx from 'clsx'
import { ArrowUp } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { comboText } from '../../lib/platform'
import { AvatarCircle, BotFace } from './icons'
import type { BoardBotOption, BoardCommentMention, BoardMemberOption } from './types'

type MentionOption = BoardCommentMention & { sub: string }

/** Isolated composer so typing never re-renders the comment list or mermaid diagrams above it. */
export function CommentComposer({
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
