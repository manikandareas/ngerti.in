import type { StatusDotTone } from '../components/ui/status-dot'
import { useMemo, useRef, useState } from 'react'
import { BOTS, MEMBERS, PROJECTS } from './types'
import type { Board, BoardCard, BoardColumn } from './types'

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

export function useGalleryTicket({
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

  const execDotTone: StatusDotTone =
    card.executionState === 'running'
      ? 'running'
      : card.executionState === 'blocked'
        ? 'attention'
        : card.executionState === 'waiting_deps' || card.executionState === 'queued'
          ? 'warning'
          : 'unread'

  return {
    board,
    allBoards,
    columns,
    allColumns,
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
    onOpenTask,
    onDownloadArtifact,
    titleDraft,
    setTitleDraft,
    instDraft,
    setInstDraft,
    artifactDraft,
    setArtifactDraft,
    resumeInfo,
    setResumeInfo,
    showResumeBox,
    setShowResumeBox,
    depMenuOpen,
    setDepMenuOpen,
    commentDraft,
    setCommentDraft,
    copied,
    setCopied,
    moveBoardOpen,
    setMoveBoardOpen,
    commentRef,
    currentCol,
    assignee,
    reviewer,
    project,
    dependencies,
    availableDeps,
    mentionMatch,
    insertMention,
    submitComment,
    execDotTone,
  }
}

export type GalleryTicketModel = ReturnType<typeof useGalleryTicket>
