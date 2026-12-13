import {
  ArrowUp,
  Bot,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileText,
  FolderGit2,
  GitBranch,
  Link2,
  Lock,
  Play,
  Plus,
  RotateCcw,
  Square,
  Star,
  Trash2,
  Users,
  X,
  Zap,
} from 'lucide-react'
import { useMemo, useRef, useState } from 'react'

import { Button } from '../components/ui/button'
import { StatusDot } from '../components/ui/status-dot'

import { AvatarCircle, CategoryIcon, PriorityBars } from './icons'
import { BOTS, MEMBERS, PROJECTS } from './types'

import type {
  Board,
  BoardCard,
  BoardColumn,
  TicketComment,
  TicketPriority,
} from './types'

type BoardTicketDetailProps = {
  board: Board
  allBoards: Board[]
  columns: BoardColumn[]
  allColumns: BoardColumn[]
  boardCards: BoardCard[]
  card: BoardCard
  cardIndex: number
  totalCards: number
  onBack: () => void
  onNavigate: (delta: -1 | 1) => void
  onSelectCard: (cardId: string) => void
  onUpdateCard: (cardId: string, patch: Partial<BoardCard>, activityText?: string) => void
  onMoveCardColumn: (cardId: string, targetColumnId: string) => void
  onMoveCardBoard: (cardId: string, targetBoardId: string, targetColumnId: string) => void
  onStartCard: (cardId: string) => void
  onStopCard: (cardId: string) => void
  onResumeCard: (cardId: string, info: string) => void
  onDeleteCard: (cardId: string) => void
  onAddComment: (cardId: string, body: string) => void
  onOpenTask: (sessionId: string, title: string, kind: 'work' | 'review') => void
  onDownloadArtifact: (name: string) => void
}

const PRIORITIES: { value: TicketPriority; label: string }[] = [
  { value: 'urgent', label: 'Urgent' },
  { value: 'high', label: 'High priority' },
  { value: 'medium', label: 'Medium priority' },
  { value: 'low', label: 'Low priority' },
  { value: 'none', label: 'No priority' },
]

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

export function BoardTicketDetail({
  board,
  allBoards,
  columns,
  allColumns,
  boardCards,
  card,
  cardIndex,
  totalCards,
  onBack,
  onNavigate,
  onSelectCard,
  onUpdateCard,
  onMoveCardColumn,
  onMoveCardBoard,
  onStartCard,
  onStopCard,
  onResumeCard,
  onDeleteCard,
  onAddComment,
  onOpenTask,
  onDownloadArtifact,
}: BoardTicketDetailProps) {
  const [titleDraft, setTitleDraft] = useState(card.title)
  const [instDraft, setInstDraft] = useState(card.instruction)
  const [artifactDraft, setArtifactDraft] = useState(card.requiredArtifactName ?? '')
  const [resumeInfo, setResumeInfo] = useState('')
  const [showResumeBox, setShowResumeBox] = useState(false)
  const [depMenuOpen, setDepMenuOpen] = useState(false)
  const [commentDraft, setCommentDraft] = useState('')
  const [copied, setCopied] = useState(false)
  const [moveBoardOpen, setMoveBoardOpen] = useState(false)
  const commentRef = useRef<HTMLTextAreaElement>(null)

  const currentCol = columns.find((c) => c.id === card.columnId) ?? columns[0]
  const assignee = BOTS.find((b) => b.id === card.assigneeBotId) ?? null
  const reviewer = BOTS.find((b) => b.id === card.reviewerBotId) ?? null
  const project = PROJECTS.find((p) => p.id === card.projectId) ?? null

  const dependencies = card.dependencyIds
    .map((id) => boardCards.find((c) => c.id === id))
    .filter((c): c is BoardCard => Boolean(c))

  const availableDeps = boardCards.filter(
    (c) => c.id !== card.id && !card.dependencyIds.includes(c.id),
  )

  const mentionMatch = useMemo(() => {
    const match = /(?:^|\s)@([a-zA-Z0-9 ]*)$/.exec(commentDraft)

    if (!match) return null
    const q = match[1].toLowerCase()
    const options = [
      ...BOTS.map((b) => ({
        id: b.id,
        name: b.name,
        kind: 'bot' as const,
        initials: b.initials,
        tone: b.avatarTone,
        sub: b.runtimeLabel,
      })),
      ...(board.visibility === 'team'
        ? MEMBERS.map((m) => ({
            id: m.id,
            name: m.name,
            kind: 'user' as const,
            initials: m.initials,
            tone: m.avatarTone,
            sub: 'Team member',
          }))
        : []),
    ].filter((item) => item.name.toLowerCase().includes(q))

    return options.length ? options : null
  }, [commentDraft, board.visibility])

  function insertMention(name: string) {
    setCommentDraft((prev) => prev.replace(/@[a-zA-Z0-9 ]*$/, `@${name} `))
    commentRef.current?.focus()
  }

  function submitComment() {
    const text = commentDraft.trim()

    if (!text) return
    onAddComment(card.id, text)
    setCommentDraft('')
  }

  const execDotTone =
    card.executionState === 'running'
      ? 'running'
      : card.executionState === 'blocked'
        ? 'attention'
        : card.executionState === 'waiting_deps' || card.executionState === 'queued'
          ? 'warning'
          : 'unread'

  return (
    <div className="flex min-h-screen flex-col bg-surface-sheet text-primary">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 flex h-12 items-center justify-between border-b border-line-control/70 bg-surface-sheet/95 px-5 backdrop-blur">
        <div className="flex min-w-0 items-center gap-2 text-[13px] text-secondary">
          <button
            type="button"
            onClick={onBack}
            className="transition-colors hover:text-primary"
          >
            Board
          </button>
          <span className="text-tertiary">/</span>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 transition-colors hover:text-primary"
          >
            {board.visibility === 'private' ? (
              <Lock className="h-3 w-3 text-tertiary" />
            ) : (
              <Users className="h-3 w-3 text-tertiary" />
            )}
            <span>{board.name}</span>
          </button>
          <span className="text-tertiary">/</span>
          <span className="font-mono text-[12px] text-tertiary">#{card.key}</span>
          <span className="truncate font-medium text-primary">{card.title}</span>
          <button
            type="button"
            onClick={() => onUpdateCard(card.id, { starred: !card.starred })}
            className={`ml-0.5 rounded p-1 transition-colors hover:bg-state-hover ${
              card.starred ? 'text-status-warning' : 'text-tertiary'
            }`}
            title="Star ticket"
          >
            <Star className="h-3.5 w-3.5" fill={card.starred ? 'currentColor' : 'none'} />
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-[12px] text-tertiary">
          <span className="mr-1 tabular-nums">
            {cardIndex + 1} / {totalCards}
          </span>
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={cardIndex <= 0}
            onClick={() => onNavigate(-1)}
            title="Previous ticket"
          >
            <ChevronUp className="h-4 w-4" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={cardIndex >= totalCards - 1}
            onClick={() => onNavigate(1)}
            title="Next ticket"
          >
            <ChevronDown className="h-4 w-4" />
          </Button>
          <Button size="icon-sm" variant="ghost" onClick={onBack} title="Back to Board (Esc)">
            <X className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* Main 2-Column Content */}
      <div className="mx-auto grid w-full max-w-[1160px] flex-1 grid-cols-1 gap-10 px-6 py-8 lg:grid-cols-[1fr_316px]">
        {/* Left Column */}
        <div className="min-w-0">
          <input
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={() => {
              const trimmed = titleDraft.trim()

              if (trimmed && trimmed !== card.title) {
                onUpdateCard(card.id, { title: trimmed }, 'updated the title')
              } else {
                setTitleDraft(card.title)
              }
            }}
            className="w-full bg-transparent text-[22px] font-semibold tracking-tight text-primary outline-none placeholder:text-tertiary"
            placeholder="Ticket title"
          />

          <textarea
            value={instDraft}
            onChange={(e) => setInstDraft(e.target.value)}
            onBlur={() => {
              if (instDraft !== card.instruction) {
                onUpdateCard(card.id, { instruction: instDraft }, 'updated instructions')
              }
            }}
            rows={3}
            className="mt-3 w-full resize-none bg-transparent text-[14px] leading-relaxed text-secondary outline-none placeholder:text-tertiary"
            placeholder="Write instructions for the assigned Bot and team..."
          />

          {/* Blocker Callout + Inline Resume with Context */}
          {card.blocker && (
            <div className="mt-4 rounded-xl border border-status-attention/35 bg-status-attention/10 p-3.5 text-[13px]">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-status-attention">Blocked — needs your input</div>
                  <p className="mt-1 text-primary">{card.blocker}</p>
                </div>
                {!showResumeBox && (
                  <Button size="sm" variant="secondary" onClick={() => setShowResumeBox(true)}>
                    Provide info &amp; resume
                  </Button>
                )}
              </div>
              {showResumeBox && (
                <div className="mt-3 space-y-2 border-t border-status-attention/20 pt-3">
                  <textarea
                    autoFocus
                    value={resumeInfo}
                    onChange={(e) => setResumeInfo(e.target.value)}
                    rows={2}
                    placeholder="Additional information or unblock instructions for the Bot..."
                    className="w-full rounded-lg border border-line-control bg-surface-sheet px-2.5 py-2 text-[13px] text-primary outline-none focus:border-line-active"
                  />
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setShowResumeBox(false)}>
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        onResumeCard(card.id, resumeInfo.trim())
                        setResumeInfo('')
                        setShowResumeBox(false)
                      }}
                    >
                      Resume card
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Review Feedback Callout */}
          {card.reviewFeedback && (
            <div className="mt-4 rounded-xl border border-status-warning/35 bg-status-warning/10 p-3.5 text-[13px]">
              <div className="font-semibold text-status-warning">Reviewer requested changes</div>
              <p className="mt-1 text-primary">{card.reviewFeedback}</p>
            </div>
          )}

          {/* Summary & Deliverables */}
          {(card.summary || card.artifacts.length > 0) && (
            <div className="mt-6 border-t border-line-control/60 pt-5">
              <h2 className="text-[13px] font-semibold text-primary">Deliverables</h2>
              {card.summary && (
                <p className="mt-2 text-[13.5px] leading-relaxed text-secondary">{card.summary}</p>
              )}
              {card.artifacts.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {card.artifacts.map((file) => (
                    <button
                      key={file.id}
                      type="button"
                      onClick={() => onDownloadArtifact(file.name)}
                      className="inline-flex items-center gap-2 rounded-lg border border-line-control bg-surface-raised px-3 py-1.5 text-[12.5px] text-primary transition-colors hover:bg-state-hover"
                    >
                      <FileText className="h-3.5 w-3.5 text-link" />
                      <span className="font-mono text-[12px]">{file.name}</span>
                      <span className="text-[11px] text-tertiary">{file.size}</span>
                      <Download className="h-3.5 w-3.5 text-tertiary" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Prerequisites / Dependencies */}
          <div className="mt-6 border-t border-line-control/60 pt-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[13px] font-semibold text-primary">
                <GitBranch className="h-3.5 w-3.5 text-tertiary" />
                <span>Prerequisites</span>
                {dependencies.length > 0 && (
                  <span className="rounded bg-surface-sunken px-1.5 py-0.5 text-[11px] font-medium text-secondary tabular-nums">
                    {dependencies.length}
                  </span>
                )}
              </div>
              <div className="relative">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!availableDeps.length}
                  onClick={() => setDepMenuOpen((o) => !o)}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add prerequisite
                </Button>
                {depMenuOpen && (
                  <div className="absolute right-0 top-full z-30 mt-1 max-h-52 w-64 overflow-y-auto rounded-xl border border-line-control bg-surface-raised p-1 shadow-xl">
                    {availableDeps.map((dep) => (
                      <button
                        key={dep.id}
                        type="button"
                        onClick={() => {
                          onUpdateCard(
                            card.id,
                            { dependencyIds: [...card.dependencyIds, dep.id] },
                            `added prerequisite ${dep.key}`,
                          )
                          setDepMenuOpen(false)
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] text-primary hover:bg-state-hover"
                      >
                        <span className="font-mono text-[11px] text-tertiary">{dep.key}</span>
                        <span className="truncate">{dep.title}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {dependencies.length > 0 ? (
              <div className="mt-2.5 space-y-1.5">
                {dependencies.map((dep) => {
                  const depCol = columns.find((c) => c.id === dep.columnId)

                  return (
                    <div
                      key={dep.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-line-control/70 bg-surface-raised px-3 py-2 text-[13px]"
                    >
                      <button
                        type="button"
                        onClick={() => onSelectCard(dep.id)}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left hover:text-link"
                      >
                        <CategoryIcon category={depCol?.category ?? 'unstarted'} />
                        <span className="font-mono text-[11.5px] text-tertiary">{dep.key}</span>
                        <span className="truncate font-medium">{dep.title}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateCard(
                            card.id,
                            { dependencyIds: card.dependencyIds.filter((id) => id !== dep.id) },
                            `removed prerequisite ${dep.key}`,
                          )
                        }
                        className="rounded p-1 text-tertiary hover:bg-state-hover hover:text-primary"
                        title="Remove prerequisite"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )
                })}
              </div>
            ) : (
              <p className="mt-1.5 text-[12.5px] text-tertiary">
                No prerequisites. This ticket can start immediately.
              </p>
            )}
          </div>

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
                    <AvatarCircle
                      initials={entry.authorInitials}
                      tone={entry.authorTone}
                      size="sm"
                    />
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
                      <AvatarCircle
                        initials={entry.authorInitials}
                        tone={entry.authorTone}
                        size="sm"
                      />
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
                    onClick={() =>
                      setCommentDraft((d) => `${d}${d.endsWith(' ') || !d ? '' : ' '}@`)
                    }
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
        </div>

        {/* Right Column: Execution & Details Side Panels */}
        <aside className="space-y-3">
          {/* Execution & Linked Task Card */}
          <div className="rounded-xl border border-line-control/70 bg-surface-raised p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <StatusDot
                  tone={execDotTone}
                  label={card.executionState}
                  className={card.executionState === 'running' ? 'animate-pulse' : undefined}
                />
                <span className="text-[12.5px] font-semibold capitalize text-primary">
                  {card.executionState === 'waiting_deps'
                    ? 'Waiting on prerequisites'
                    : card.executionState === 'running'
                      ? card.stage === 'review'
                        ? 'Reviewing'
                        : 'Running'
                      : card.executionState}
                </span>
                {currentCol.autoStart && (
                  <span
                    title="Column has autoStart enabled"
                    className="inline-flex items-center gap-0.5 rounded bg-status-warning/15 px-1.5 py-0.5 text-[10px] font-medium text-status-warning"
                  >
                    <Zap className="h-2.5 w-2.5" />
                    Auto
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1500)
                }}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11.5px] text-secondary transition-colors hover:bg-state-hover hover:text-primary"
                title="Copy ticket link"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>
            </div>

            <div className="mt-3">
              {card.executionState === 'running' ? (
                <Button
                  size="sm"
                  variant="destructive"
                  className="w-full"
                  onClick={() => onStopCard(card.id)}
                >
                  <Square className="h-3 w-3 fill-current" />
                  Stop execution
                </Button>
              ) : card.executionState === 'blocked' ? (
                <Button
                  size="sm"
                  variant="primary"
                  className="w-full"
                  onClick={() => setShowResumeBox((v) => !v)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Resume execution
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="primary"
                  className="w-full"
                  onClick={() => onStartCard(card.id)}
                >
                  <Play className="h-3 w-3 fill-current" />
                  {card.executionState === 'waiting_deps' ? 'Start when ready' : 'Start execution'}
                </Button>
              )}
            </div>

            <div className="mt-3 border-t border-line-control/60 pt-3">
              {card.workSessionId || card.reviewSessionId ? (
                <div className="space-y-1.5">
                  {card.workSessionId && (
                    <button
                      type="button"
                      onClick={() => onOpenTask(card.workSessionId!, card.title, 'work')}
                      className="flex w-full items-center justify-between rounded-lg border border-line-control/60 bg-surface-sunken px-2.5 py-2 text-left text-[12px] transition-colors hover:border-line-control hover:bg-state-hover"
                    >
                      <span className="flex items-center gap-2">
                        <Bot className="h-3.5 w-3.5 text-link" />
                        <span className="font-medium text-primary">Work Task</span>
                        <span className="font-mono text-[11px] text-tertiary">
                          {card.workSessionId}
                        </span>
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-tertiary" />
                    </button>
                  )}
                  {card.reviewSessionId && (
                    <button
                      type="button"
                      onClick={() => onOpenTask(card.reviewSessionId!, card.title, 'review')}
                      className="flex w-full items-center justify-between rounded-lg border border-line-control/60 bg-surface-sunken px-2.5 py-2 text-left text-[12px] transition-colors hover:border-line-control hover:bg-state-hover"
                    >
                      <span className="flex items-center gap-2">
                        <Bot className="h-3.5 w-3.5 text-status-success" />
                        <span className="font-medium text-primary">Review Task</span>
                        <span className="font-mono text-[11px] text-tertiary">
                          {card.reviewSessionId}
                        </span>
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-tertiary" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="rounded-lg bg-surface-sunken/80 px-2.5 py-2 text-[11.5px] leading-snug text-tertiary">
                  No Task yet · created automatically when execution starts.
                </div>
              )}
            </div>
          </div>

          {/* Details Card */}
          <div className="rounded-xl border border-line-control/70 bg-surface-raised p-4">
            <h3 className="mb-3.5 text-[12px] font-semibold text-tertiary">Details</h3>

            <div className="space-y-3 text-[13px]">
              {/* Status / Column */}
              <div className="grid grid-cols-[96px_1fr] items-center gap-2">
                <span className="text-secondary">Column</span>
                <div className="flex items-center gap-1.5">
                  <CategoryIcon category={currentCol.category} className="h-3.5 w-3.5 shrink-0" />
                  <select
                    value={card.columnId}
                    onChange={(e) => onMoveCardColumn(card.id, e.target.value)}
                    className="w-full cursor-pointer rounded bg-transparent py-0.5 font-medium text-primary outline-none hover:bg-state-hover"
                  >
                    {columns.map((col) => (
                      <option key={col.id} value={col.id} className="bg-surface-raised text-primary">
                        {col.name} {col.autoStart ? '⚡' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Priority */}
              <div className="grid grid-cols-[96px_1fr] items-center gap-2">
                <span className="text-secondary">Priority</span>
                <div className="flex items-center gap-2">
                  <PriorityBars priority={card.priority} />
                  <select
                    value={card.priority}
                    onChange={(e) =>
                      onUpdateCard(
                        card.id,
                        { priority: e.target.value as TicketPriority },
                        `set priority to ${e.target.value}`,
                      )
                    }
                    className="w-full cursor-pointer rounded bg-transparent py-0.5 text-primary outline-none hover:bg-state-hover"
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p.value} value={p.value} className="bg-surface-raised text-primary">
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Assignee Bot */}
              <div className="grid grid-cols-[96px_1fr] items-center gap-2">
                <span className="text-secondary">Assignee</span>
                <div className="flex items-center gap-2">
                  {assignee ? (
                    <AvatarCircle initials={assignee.initials} tone={assignee.avatarTone} size="xs" />
                  ) : (
                    <span className="h-4 w-4 shrink-0 rounded-full border border-dashed border-line-control" />
                  )}
                  <select
                    value={card.assigneeBotId ?? ''}
                    onChange={(e) => {
                      const nextId = e.target.value || null
                      const nextBot = BOTS.find((b) => b.id === nextId)

                      onUpdateCard(
                        card.id,
                        { assigneeBotId: nextId },
                        nextBot ? `assigned to ${nextBot.name}` : 'removed assignee',
                      )
                    }}
                    className="w-full cursor-pointer rounded bg-transparent py-0.5 text-primary outline-none hover:bg-state-hover"
                  >
                    <option value="" className="bg-surface-raised text-primary">
                      Unassigned
                    </option>
                    {BOTS.map((b) => (
                      <option key={b.id} value={b.id} className="bg-surface-raised text-primary">
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Reviewer Bot */}
              <div className="grid grid-cols-[96px_1fr] items-center gap-2">
                <span className="text-secondary">Reviewer</span>
                <div className="flex items-center gap-2">
                  {reviewer ? (
                    <AvatarCircle initials={reviewer.initials} tone={reviewer.avatarTone} size="xs" />
                  ) : (
                    <span className="h-4 w-4 shrink-0 rounded-full border border-dashed border-line-control" />
                  )}
                  <select
                    value={card.reviewerBotId ?? ''}
                    onChange={(e) =>
                      onUpdateCard(card.id, { reviewerBotId: e.target.value || null })
                    }
                    className="w-full cursor-pointer rounded bg-transparent py-0.5 text-primary outline-none hover:bg-state-hover"
                  >
                    <option value="" className="bg-surface-raised text-primary">
                      None
                    </option>
                    {BOTS.filter((b) => b.id !== card.assigneeBotId).map((b) => (
                      <option key={b.id} value={b.id} className="bg-surface-raised text-primary">
                        {b.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Project */}
              <div className="grid grid-cols-[96px_1fr] items-center gap-2">
                <span className="text-secondary">Project</span>
                <div className="flex items-center gap-1.5">
                  <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-tertiary" />
                  <select
                    value={card.projectId ?? ''}
                    onChange={(e) => {
                      const nextId = e.target.value || null
                      const nextProj = PROJECTS.find((p) => p.id === nextId)

                      onUpdateCard(
                        card.id,
                        { projectId: nextId },
                        nextProj ? `linked project ${nextProj.name}` : 'unlinked project',
                      )
                    }}
                    className="w-full cursor-pointer rounded bg-transparent py-0.5 text-primary outline-none hover:bg-state-hover"
                  >
                    <option value="" className="bg-surface-raised text-primary">
                      No project
                    </option>
                    {PROJECTS.map((p) => (
                      <option key={p.id} value={p.id} className="bg-surface-raised text-primary">
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {project && (
                <div className="pl-[104px] font-mono text-[11px] text-tertiary">{project.repo}</div>
              )}

              {/* Required Artifact Filename */}
              <div className="grid grid-cols-[96px_1fr] items-center gap-2">
                <span className="text-secondary">Required file</span>
                <input
                  value={artifactDraft}
                  onChange={(e) => setArtifactDraft(e.target.value)}
                  onBlur={() => {
                    const trimmed = artifactDraft.trim() || null

                    if (trimmed !== card.requiredArtifactName) {
                      onUpdateCard(card.id, { requiredArtifactName: trimmed })
                    }
                  }}
                  placeholder="Optional filename"
                  className="w-full rounded bg-transparent px-1 py-0.5 font-mono text-[12px] text-primary outline-none placeholder:font-sans placeholder:text-tertiary hover:bg-state-hover focus:bg-surface-sunken"
                />
              </div>
            </div>

            {/* Footer */}
            <div className="mt-5 flex items-center justify-between border-t border-line-control/70 pt-3.5 text-[11.5px] text-tertiary">
              <span>
                #{card.key} · {card.createdAt}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setMoveBoardOpen((o) => !o)}
                  className="rounded px-1.5 py-0.5 text-secondary hover:bg-state-hover hover:text-primary"
                >
                  Move board
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteCard(card.id)}
                  className="rounded p-1 text-tertiary hover:bg-status-danger/15 hover:text-status-danger"
                  title="Delete ticket"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {moveBoardOpen && (
              <div className="mt-3 rounded-lg border border-line-control bg-surface-sunken p-2.5 text-[12px]">
                <div className="mb-1.5 font-medium text-secondary">Move to another board</div>
                <div className="space-y-1">
                  {allBoards
                    .filter((b) => b.id !== board.id)
                    .map((targetBoard) => {
                      const firstCol = allColumns.find((c) => c.boardId === targetBoard.id)

                      if (!firstCol) return null

                      return (
                        <button
                          key={targetBoard.id}
                          type="button"
                          onClick={() => {
                            onMoveCardBoard(card.id, targetBoard.id, firstCol.id)
                            setMoveBoardOpen(false)
                          }}
                          className="flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-primary hover:bg-state-hover"
                        >
                          <span className="flex items-center gap-1.5">
                            {targetBoard.visibility === 'private' ? (
                              <Lock className="h-3 w-3 text-tertiary" />
                            ) : (
                              <Users className="h-3 w-3 text-tertiary" />
                            )}
                            {targetBoard.name}
                          </span>
                          <span className="text-[10.5px] uppercase text-tertiary">
                            {targetBoard.visibility}
                          </span>
                        </button>
                      )
                    })}
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
