import { BOTS } from './types'
import type { BoardCard } from './types'

import { useBoardDrafts, useBoardSelection } from './useBoardDrafts.ts'
import { executionActions } from './executionActions.ts'

export function ticketActions(
  drafts: ReturnType<typeof useBoardDrafts>,
  selection: ReturnType<typeof useBoardSelection>,
  execution: ReturnType<typeof executionActions>,
) {
  const {
    boards,
    setBoards,
    columns,
    cards,
    setCards,
    setActiveBoardId,
    selectedCardId,
    setSelectedCardId,
    setQuickAddColId,
    quickAddTitle,
    setQuickAddTitle,
    quickAddAssignee,
    setQuickAddAssignee,
    quickAddProject,
    setQuickAddProject,
  } = drafts
  const { showToast, activeBoard } = selection
  const { appendActivity, handleStartCard, unlockDependents } = execution

  function handleMoveCardColumn(
    cardId: string,
    targetColumnId: string,
    beforeCardId?: string | null,
  ) {
    const card = cards.find((c) => c.id === cardId)
    const targetCol = columns.find((c) => c.id === targetColumnId)

    if (!card || !targetCol) return

    const colCards = cards
      .filter((c) => c.boardId === card.boardId && c.columnId === targetColumnId && c.id !== cardId)
      .sort((a, b) => a.order - b.order)

    let nextOrder = 1000

    if (beforeCardId) {
      const idx = colCards.findIndex((c) => c.id === beforeCardId)

      if (idx === 0) nextOrder = colCards[0].order / 2
      else if (idx > 0) nextOrder = (colCards[idx - 1].order + colCards[idx].order) / 2
      else nextOrder = (colCards[colCards.length - 1]?.order ?? 0) + 1000
    } else {
      nextOrder = (colCards[colCards.length - 1]?.order ?? 0) + 1000
    }

    const colChanged = card.columnId !== targetColumnId
    const nextCards = cards.map((c) =>
      c.id === cardId
        ? {
            ...c,
            columnId: targetColumnId,
            order: nextOrder,
            executionState:
              targetCol.category === 'done' && c.executionState !== 'running'
                ? ('done' as const)
                : c.executionState,
          }
        : c,
    )

    setCards(nextCards)

    if (colChanged) {
      appendActivity(cardId, `moved to ${targetCol.name}`)
      if (targetCol.category === 'done') {
        unlockDependents(cardId, nextCards)
      } else if (targetCol.autoStart && card.executionState === 'idle') {
        handleStartCard(cardId, true)
      }
    }
  }

  function handleMoveCardBoard(cardId: string, targetBoardId: string, targetColumnId: string) {
    const targetBoard = boards.find((b) => b.id === targetBoardId)

    if (!targetBoard) return
    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? { ...c, boardId: targetBoardId, columnId: targetColumnId, order: Date.now() }
          : c,
      ),
    )
    setActiveBoardId(targetBoardId)
    showToast(`Moved ticket to ${targetBoard.name}`)
  }

  function handleDeleteCard(cardId: string) {
    const card = cards.find((c) => c.id === cardId)

    if (!card) return
    if (card.executionState === 'running') {
      showToast('Stop the running Bot before deleting this ticket.')

      return
    }
    setCards((prev) => prev.filter((c) => c.id !== cardId))
    if (selectedCardId === cardId) setSelectedCardId(null)
    showToast(`Deleted ${card.key}`)
  }

  function handleAddComment(cardId: string, body: string) {
    const newComment = {
      id: `cmt-${Date.now()}`,
      kind: 'comment' as const,
      authorType: 'user' as const,
      authorId: 'u-vito',
      authorName: 'Vito Manik',
      authorInitials: 'VM',
      authorTone: 'sky' as const,
      body,
      createdAt: 'Just now',
    }

    setCards((prev) =>
      prev.map((c) => (c.id === cardId ? { ...c, comments: [...c.comments, newComment] } : c)),
    )

    const mentionedBot = BOTS.find((b) => body.toLowerCase().includes(`@${b.name.toLowerCase()}`))

    if (mentionedBot) {
      const targetCard = cards.find((c) => c.id === cardId)

      setTimeout(() => {
        const replyBody =
          mentionedBot.id === targetCard?.assigneeBotId
            ? `Acknowledged! Updating ${targetCard.workSessionId ?? 'my task context'} with your note and continuing now.`
            : mentionedBot.role === 'chief'
              ? `Noted on ${targetCard?.key}. I can adjust columns or reassign this ticket whenever you're ready.`
              : `Saw your mention on ${targetCard?.key}. I'll verify the submitted deliverables against your note.`

        setCards((prev) =>
          prev.map((c) =>
            c.id === cardId
              ? {
                  ...c,
                  comments: [
                    ...c.comments,
                    {
                      id: `bot-cmt-${Date.now()}`,
                      kind: 'comment',
                      authorType: 'bot',
                      authorId: mentionedBot.id,
                      authorName: mentionedBot.name,
                      authorInitials: mentionedBot.initials,
                      authorTone: mentionedBot.avatarTone,
                      body: replyBody,
                      createdAt: 'Just now',
                    },
                  ],
                }
              : c,
          ),
        )
      }, 650)
    }
  }

  function handleCreateCard(columnId: string) {
    const title = quickAddTitle.trim()

    if (!title) return
    const col = columns.find((c) => c.id === columnId)
    const nextNum = activeBoard.nextNumber
    const newId = `card-${Date.now()}`
    const assigneeBotId = quickAddAssignee || null
    const projectId = quickAddProject || activeBoard.defaultProjectId || null
    const colCards = cards.filter((c) => c.boardId === activeBoard.id && c.columnId === columnId)
    const maxOrder = colCards.reduce((m, c) => Math.max(m, c.order), 0)

    const shouldAutoStart = Boolean(col?.autoStart && assigneeBotId)
    const sessionId = shouldAutoStart ? `task-${crypto.randomUUID().slice(0, 8)}` : null

    const newCard: BoardCard = {
      id: newId,
      boardId: activeBoard.id,
      columnId,
      order: maxOrder + 1000,
      key: `${activeBoard.keyPrefix}-${nextNum}`,
      title,
      instruction: '',
      priority: 'medium',
      projectId,
      assigneeBotId,
      reviewerBotId: null,
      dependencyIds: [],
      requiredArtifactName: null,
      executionState: shouldAutoStart ? 'running' : 'idle',
      stage: 'work',
      workSessionId: sessionId,
      reviewSessionId: null,
      blocker: null,
      reviewFeedback: null,
      summary: null,
      artifacts: [],
      createdAt: 'Just now',
      createdBy: 'Vito Manik',
      comments: [
        {
          id: `act-${Date.now()}`,
          kind: 'activity',
          authorType: 'user',
          authorId: 'u-vito',
          authorName: 'Vito Manik',
          authorInitials: 'VM',
          authorTone: 'sky',
          body: shouldAutoStart
            ? `created ticket in ${col?.name} (autoStart → ${sessionId})`
            : 'created the ticket',
          createdAt: 'Just now',
        },
      ],
    }

    setBoards((prev) =>
      prev.map((b) => (b.id === activeBoard.id ? { ...b, nextNumber: b.nextNumber + 1 } : b)),
    )
    setCards((prev) => [...prev, newCard])
    setQuickAddTitle('')
    setQuickAddAssignee('')
    setQuickAddProject('')
    setQuickAddColId(null)
    showToast(
      shouldAutoStart
        ? `Created ${newCard.key} and auto-started ${sessionId}`
        : `Created ${newCard.key}`,
    )
  }

  return {
    handleMoveCardColumn,
    handleMoveCardBoard,
    handleDeleteCard,
    handleAddComment,
    handleCreateCard,
  }
}
