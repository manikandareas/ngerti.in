import { t } from '../../i18n'

import type { StatusDotTone } from '../../components/ui/status-dot'
import type { AgentProvider } from '../../types/runtime'

export type BoardVisibility = 'team' | 'private'
export type ColumnCategory = 'backlog' | 'unstarted' | 'started' | 'review' | 'done' | 'canceled'
export type TicketPriority = 'none' | 'low' | 'medium' | 'high' | 'urgent'
export type BoardRunState =
  'idle' | 'waiting_deps' | 'queued' | 'running' | 'cancel_requested' | 'blocked' | 'unknown'

export type BoardSummary = {
  id: string
  team_id: string
  owner_id: string
  visibility: BoardVisibility
  name: string
  key_prefix: string
  description: string | null
  default_project_id: string | null
  is_default: boolean
  starred: boolean
  revision: number
  created_at: string
  updated_at: string
}

export type BoardColumnItem = {
  id: string
  board_id: string
  name: string
  category: ColumnCategory
  color: string | null
  order: number
  auto_start: boolean
  revision: number
}

export type BoardArtifactItem = {
  sessionId: string
  groupId: string
  fileId: string
  name: string
}

export type BoardCardItem = {
  id: string
  board_id: string
  column_id: string
  order: number
  key: string
  number: number
  is_done: boolean
  revision: number
  title: string
  instruction: string
  priority: TicketPriority
  project_id: string | null
  assignee_agent_id: string | null
  assignee_name: string | null
  reviewer_agent_id: string | null
  reviewer_name: string | null
  run_state: BoardRunState
  stage: 'work' | 'review'
  dependency_ids: string[]
  start_requested: boolean
  required_artifact_name: string | null
  blocker: string | null
  submission: { summary: string } | null
  review_feedback: string | null
  review_decision: { decision: 'approve' | 'request_changes'; findings: string } | null
  run_status:
    'waiting_deps' | 'queued' | 'running' | 'cancel_requested' | 'blocked' | 'unknown' | null
  claimed_at: string | null
  work_session_id: string | null
  review_session_id: string | null
  can_open_work_session?: boolean
  can_open_review_session?: boolean
  starred: boolean
  created_by: string
  created_by_name: string
  created_at: string
  updated_at: string
  artifacts: BoardArtifactItem[]
}

export type BoardCommentMention = {
  type: 'user' | 'bot'
  id: string
  label: string
}

export type BoardCommentItem = {
  id: string
  board_id: string
  card_id: string
  kind: 'comment' | 'activity'
  author_type: 'user' | 'bot' | 'system'
  author_id: string
  author_name: string
  body: string
  mentions: BoardCommentMention[]
  created_at: string
}

export type BoardBotOption = {
  id: string
  name: string
  runtime_label: string | null
  avatar?: string | null
  avatar_background?: string | null
  provider?: AgentProvider
}

export type BoardProjectOption = {
  id: string
  name: string
  root_path: string
}

export type BoardMemberOption = {
  id: string
  name: string
  email: string
  role: string
}

export type BoardsListResponse = {
  boards: BoardSummary[]
  bots: BoardBotOption[]
  projects: BoardProjectOption[]
  members: BoardMemberOption[]
}

export type BoardDetailResponse = {
  board: BoardSummary
  boards: BoardSummary[]
  columns: BoardColumnItem[]
  cards: BoardCardItem[]
  bots: BoardBotOption[]
  projects: BoardProjectOption[]
  members: BoardMemberOption[]
}

export type BoardCardDetailResponse = {
  board: BoardSummary
  columns: BoardColumnItem[]
  card: BoardCardItem
  comments: BoardCommentItem[]
}

export const CATEGORY_OPTIONS: { value: ColumnCategory; label: string }[] = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'unstarted', label: 'Todo' },
  { value: 'started', label: 'In Progress' },
  { value: 'review', label: 'In Review' },
  { value: 'done', label: 'Done' },
  { value: 'canceled', label: 'Canceled' },
]

export const PRIORITY_OPTIONS: { value: TicketPriority; label: string }[] = [
  { value: 'urgent', label: 'Urgent' },
  { value: 'high', label: 'High priority' },
  { value: 'medium', label: 'Medium priority' },
  { value: 'low', label: 'Low priority' },
  { value: 'none', label: 'No priority' },
]

export function formatShortDate(iso: string): string {
  const date = new Date(iso)

  if (Number.isNaN(date.getTime())) return ''
  const diffMs = Date.now() - date.getTime()
  const mins = Math.floor(diffMs / 60_000)

  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)

  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)

  if (days < 7) return `${days}d ago`

  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)

  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()

  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase()
}

export function runStatusTone(status: BoardCardItem['run_status']): StatusDotTone {
  if (status === 'running') return 'running'
  if (status === 'blocked' || status === 'unknown') return 'attention'

  return 'warning'
}

export function runStatusLabel(card: Pick<BoardCardItem, 'run_status' | 'stage' | 'is_done'>) {
  switch (card.run_status) {
    case 'cancel_requested':
      return t('Stopping…')
    case 'running':
      return card.stage === 'review' ? t('Reviewing') : t('Running')
    case 'waiting_deps':
      return t('Waiting on prerequisites')
    case 'queued':
      return t('Queued')
    case 'unknown':
      return t('Needs confirmation')
    case 'blocked':
      return t('Blocked')
    case null:
      return card.is_done ? t('Done') : t('Idle')
  }
}

/** Where a dragged item would land if dropped now. */
export type DragPreview =
  | {
      kind: 'card'
      id: string
      columnId: string
      beforeId: string | null
      width: number
      height: number
    }
  | { kind: 'column'; id: string; index: number; width: number; height: number }

/** Columns in the order the drag preview shows them. */
export function previewColumns(columns: BoardColumnItem[], preview: DragPreview | null) {
  if (preview?.kind !== 'column') return columns
  const dragged = columns.find((col) => col.id === preview.id)

  if (!dragged) return columns
  const rest = columns.filter((col) => col.id !== preview.id)

  rest.splice(preview.index, 0, dragged)

  return rest
}

export type BoardFilters = { project: string; bot: string; exec: string }
export const NO_FILTERS: BoardFilters = { project: 'all', bot: 'all', exec: 'all' }

// A mention left unanswered this long is no longer shown as in progress.
export const REPLY_WINDOW_MS = 10 * 60_000

/**
 * Cross-browser auto-size helper for textareas (WKWebView on macOS 14/15 does
 * not support CSS `field-sizing: content`).
 */
export function autoSizeTextarea(el: HTMLTextAreaElement | null) {
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

/**
 * Bots @mentioned in a recent comment that have not commented since: the
 * server wakes them in the background, so their reply is the only signal.
 */
export function awaitingBots(comments: BoardCommentItem[], now = Date.now()) {
  const waiting = new Map<string, BoardCommentMention>()

  for (const entry of comments) {
    if (entry.kind !== 'comment') continue
    if (entry.author_type === 'bot') waiting.delete(entry.author_id)
    else if (now - Date.parse(entry.created_at) < REPLY_WINDOW_MS)
      for (const m of entry.mentions) if (m.type === 'bot') waiting.set(m.id, m)
  }

  return [...waiting.values()]
}

/** Milliseconds until the earliest active awaiting-bot window expires, or null if none. */
export function nextAwaitingExpiryMs(comments: BoardCommentItem[], now = Date.now()): number | null {
  const active = new Map<string, number>()

  for (const entry of comments) {
    if (entry.kind !== 'comment') continue
    if (entry.author_type === 'bot') active.delete(entry.author_id)
    else {
      const expiresAt = Date.parse(entry.created_at) + REPLY_WINDOW_MS

      if (expiresAt > now) {
        for (const m of entry.mentions) if (m.type === 'bot') active.set(m.id, expiresAt)
      }
    }
  }
  if (!active.size) return null
  const earliest = Math.min(...active.values())

  return Math.max(0, earliest - now)
}
