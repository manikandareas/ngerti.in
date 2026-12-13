import type { Board, BoardCard, BoardColumn, BoardComment } from './workspace-board-contracts'

export function deriveKeyPrefix(name: string): string {
  const letters = name.replace(/[^A-Za-z0-9]/g, '').toUpperCase()

  if (letters.length >= 2) return letters.slice(0, 4)

  return 'BRD'
}

export function boardView(board: Board) {
  return {
    id: board._id,
    team_id: board.teamId,
    owner_id: board.ownerId,
    visibility: board.visibility,
    name: board.name,
    key_prefix: board.keyPrefix,
    description: board.description ?? null,
    default_project_id: board.defaultProjectId ?? null,
    is_default: Boolean(board.isDefault),
    starred: Boolean(board.starred),
    revision: board.revision,
    created_at: board.createdAt.toISOString(),
    updated_at: board.updatedAt.toISOString(),
  }
}

export function columnView(column: BoardColumn) {
  return {
    id: column._id,
    board_id: column.boardId,
    name: column.name,
    category: column.category,
    color: column.color ?? null,
    order: column.order,
    auto_start: column.autoStart,
    revision: column.revision,
  }
}

export function cardView(
  card: BoardCard,
  access?: { canOpenWorkSession?: boolean; canOpenReviewSession?: boolean },
) {
  const runStatus = card.outcomeUnknown
    ? 'unknown'
    : card.stopRequested
      ? 'cancel_requested'
      : card.currentRun
        ? 'running'
        : card.startRequested
          ? card.runState === 'waiting_deps'
            ? 'waiting_deps'
            : 'queued'
          : card.runState === 'blocked'
            ? 'blocked'
            : null

  return {
    id: card._id,
    board_id: card.boardId,
    column_id: card.columnId,
    order: card.order,
    key: card.key,
    number: card.number,
    is_done: card.isDone,
    revision: card.revision,
    title: card.title,
    instruction: card.instruction ?? '',
    priority: card.priority ?? 'none',
    project_id: card.projectId ?? null,
    assignee_agent_id: card.assignee_agent_id,
    assignee_name: card.assigneeName,
    reviewer_agent_id: card.reviewer_agent_id,
    reviewer_name: card.reviewerName,
    run_state: card.runState,
    stage: card.stage,
    dependency_ids: card.dependency_ids,
    start_requested: card.startRequested,
    required_artifact_name: card.required_artifact_name,
    blocker: card.blocker ?? null,
    submission: card.summary ? { summary: card.summary } : null,
    review_feedback: card.feedback ?? null,
    review_decision: card.review ?? null,
    run_status: runStatus,
    claimed_at: card.currentRun?.startedAt.toISOString() ?? null,
    work_session_id: card.workStarted ? card.workSessionId : null,
    review_session_id: card.reviewStarted ? card.reviewSessionId : null,
    can_open_work_session: access?.canOpenWorkSession,
    can_open_review_session: access?.canOpenReviewSession,
    starred: Boolean(card.starred),
    created_by: card.createdBy,
    created_by_name: card.createdByName,
    created_at: card.createdAt.toISOString(),
    updated_at: card.updatedAt.toISOString(),
    artifacts:
      card.candidate?.files.map((file) => ({
        ...file,
        sessionId: card.workSessionId ?? card.candidate?.sessionId ?? '',
      })) ?? [],
  }
}

export function commentView(comment: BoardComment) {
  return {
    id: comment._id,
    board_id: comment.boardId,
    card_id: comment.cardId,
    kind: comment.kind,
    author_type: comment.authorType,
    author_id: comment.authorId,
    author_name: comment.authorName,
    body: comment.body,
    mentions: comment.mentions ?? [],
    created_at: comment.createdAt.toISOString(),
  }
}
