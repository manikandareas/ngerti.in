import { ArrowUp, Bot } from 'lucide-react'
import { Button } from '../components/ui/button'
import { AvatarCircle } from './icons'
import type { TicketComment } from './types'

import type { GalleryTicketModel } from './useGalleryTicket.ts'

function renderCommentBody(body: string) {
  const parts = body.split(
    /(@(?:Chief of Staff|DevBot|ReviewBot|OpsBot|Vito Manik|Jonas Weber|Lea Braun|Tom Fischer))/g,
  )

  return parts.map((part, i) =>
    part.startsWith('@') ? (
      <span
        key={i}
        className="rounded bg-action-primary/15 px-1 py-0.5 text-[12.5px] font-medium text-link"
      >
        {part}
      </span>
    ) : (
      <span key={i}>{part}</span>
    ),
  )
}

export function TicketComments({ ticket }: { ticket: GalleryTicketModel }) {
  const {
    board,
    card,
    commentDraft,
    setCommentDraft,
    commentRef,
    mentionMatch,
    insertMention,
    submitComment,
  } = ticket

  return (
    <>
      {/* Activity & Comments Timeline */}
      <div className="mt-6 border-t border-line-control/60 pt-5">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-primary">Activity &amp; Comments</h2>
          <span className="text-[11.5px] text-tertiary">
            {board.visibility === 'team'
              ? 'Visible to Team · @mention a Bot to invoke'
              : 'Private board · only visible to you'}
          </span>
        </div>

        <div className="space-y-3">
          {card.comments.map((entry: TicketComment) =>
            entry.kind === 'activity' ? (
              <div
                key={entry.id}
                className="flex items-center gap-2.5 text-[12.5px] text-secondary"
              >
                <AvatarCircle initials={entry.authorInitials} tone={entry.authorTone} size="sm" />
                <span>
                  <strong className="font-medium text-primary">{entry.authorName}</strong>{' '}
                  {entry.body} <span className="text-tertiary">· {entry.createdAt}</span>
                </span>
              </div>
            ) : (
              <div
                key={entry.id}
                className="rounded-xl border border-line-control/70 bg-surface-raised px-4 py-3"
              >
                <div className="flex items-center gap-2 text-[12.5px]">
                  <AvatarCircle initials={entry.authorInitials} tone={entry.authorTone} size="sm" />
                  <span className="font-medium text-primary">{entry.authorName}</span>
                  {entry.authorType === 'bot' && (
                    <span className="inline-flex items-center gap-1 rounded bg-surface-sunken px-1.5 py-0.5 text-[10.5px] font-medium text-secondary">
                      <Bot className="h-3 w-3" />
                      Bot
                    </span>
                  )}
                  <span className="text-tertiary">{entry.createdAt}</span>
                </div>
                <p className="mt-2 pl-7 text-[13.5px] leading-relaxed text-primary">
                  {renderCommentBody(entry.body)}
                </p>
              </div>
            ),
          )}
        </div>

        {/* Comment Composer with @mention Autocomplete */}
        <div className="relative mt-4 rounded-xl border border-line-control bg-surface-raised p-3 focus-within:border-line-active">
          {mentionMatch && (
            <div className="absolute bottom-full left-0 z-30 mb-2 w-72 overflow-hidden rounded-xl border border-line-control bg-surface-raised p-1 shadow-xl">
              <div className="px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-tertiary">
                {board.visibility === 'team' ? 'Mention Team or Bot' : 'Mention Bot'}
              </div>
              {mentionMatch.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => insertMention(opt.name)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[12.5px] text-primary hover:bg-state-hover"
                >
                  <AvatarCircle initials={opt.initials} tone={opt.tone} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{opt.name}</div>
                    <div className="truncate text-[11px] text-tertiary">{opt.sub}</div>
                  </div>
                </button>
              ))}
            </div>
          )}

          <textarea
            ref={commentRef}
            value={commentDraft}
            onChange={(e) => setCommentDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                submitComment()
              }
            }}
            rows={3}
            placeholder={
              board.visibility === 'team'
                ? 'Leave a comment... Type @ to mention a Team member or Bot'
                : 'Leave a note or @mention a Bot...'
            }
            className="w-full resize-none bg-transparent text-[13.5px] text-primary outline-none placeholder:text-tertiary"
          />
          <div className="mt-2 flex items-center justify-between">
            <span className="text-[11px] text-tertiary">
              @mention a Bot to trigger a reply · ⌘+Enter to send
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                size="icon-sm"
                variant="ghost"
                onClick={() => setCommentDraft((d) => `${d}${d.endsWith(' ') || !d ? '' : ' '}@`)}
                title="Mention"
              >
                @
              </Button>
              <Button
                size="icon-sm"
                variant="primary"
                disabled={!commentDraft.trim()}
                onClick={submitComment}
                title="Send comment"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}
