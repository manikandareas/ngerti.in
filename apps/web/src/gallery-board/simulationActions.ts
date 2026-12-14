import type { BoardCard } from './types'

import { useBoardDrafts, useBoardSelection } from './useBoardDrafts.ts'
import { executionActions } from './executionActions.ts'

export function simulationActions(
  drafts: ReturnType<typeof useBoardDrafts>,
  selection: ReturnType<typeof useBoardSelection>,
  execution: ReturnType<typeof executionActions>,
) {
  const { setBoards, setColumns, cards, setCards } = drafts
  const { showToast, activeBoard, boardColumns, allCardsInBoard } = selection
  const { appendActivity, unlockDependents } = execution

  // 3-Tier Agent Tool Simulator
  function simChiefAddColumn() {
    if (boardColumns.some((c) => c.name.toLowerCase() === 'qa staging')) {
      showToast('Chief of Staff: "QA Staging" already exists on this board.')

      return
    }
    const maxOrder = boardColumns.reduce((m, c) => Math.max(m, c.order), 0)

    setColumns((prev) => [
      ...prev,
      {
        id: `col-qa-${Date.now()}`,
        boardId: activeBoard.id,
        name: 'QA Staging',
        category: 'review',
        order: maxOrder + 1000,
        autoStart: false,
      },
    ])
    showToast('Chief of Staff → board_create_column("QA Staging")')
  }

  function simBotCreateTicket() {
    const targetCol = boardColumns.find((c) => c.category === 'unstarted') ?? boardColumns[0]

    if (!targetCol) return
    const nextNum = activeBoard.nextNumber
    const newCard: BoardCard = {
      id: `card-bot-${Date.now()}`,
      boardId: activeBoard.id,
      columnId: targetCol.id,
      order: Date.now(),
      key: `${activeBoard.keyPrefix}-${nextNum}`,
      title: 'Fix flaky webhook retry backoff in Checkout revamp',
      instruction: 'Auto-filed by DevBot during Project run on ngertiin/checkout-web.',
      priority: 'high',
      projectId: 'proj-checkout',
      assigneeBotId: 'bot-dev',
      reviewerBotId: 'bot-review',
      dependencyIds: [],
      requiredArtifactName: 'webhook-backoff.patch',
      executionState: 'idle',
      stage: 'work',
      workSessionId: null,
      reviewSessionId: null,
      blocker: null,
      reviewFeedback: null,
      summary: null,
      artifacts: [],
      createdAt: 'Just now',
      createdBy: 'DevBot',
      comments: [
        {
          id: `act-bot-${Date.now()}`,
          kind: 'activity',
          authorType: 'bot',
          authorId: 'bot-dev',
          authorName: 'DevBot',
          authorInitials: 'DB',
          authorTone: 'sky',
          body: 'created ticket via board_create_card (Project: Checkout revamp)',
          createdAt: 'Just now',
        },
      ],
    }

    setBoards((prev) =>
      prev.map((b) => (b.id === activeBoard.id ? { ...b, nextNumber: b.nextNumber + 1 } : b)),
    )
    setCards((prev) => [...prev, newCard])
    showToast(`DevBot → board_create_card(${newCard.key})`)
  }

  function simBotSubmitWork() {
    const runningWork = allCardsInBoard.find(
      (c) => c.executionState === 'running' && c.stage === 'work',
    )

    if (!runningWork) {
      showToast('No running work ticket. Start a card or drag one to an autoStart column.')

      return
    }
    const hasReviewer = Boolean(runningWork.reviewerBotId)
    const targetCol = hasReviewer
      ? (boardColumns.find((c) => c.category === 'review') ??
        boardColumns.find((c) => c.category === 'done'))
      : boardColumns.find((c) => c.category === 'done')

    if (!targetCol) return

    const fileName =
      runningWork.requiredArtifactName ?? `${runningWork.key.toLowerCase()}-output.md`
    const reviewSessionId = hasReviewer
      ? (runningWork.reviewSessionId ?? `task-${crypto.randomUUID().slice(0, 8)}`)
      : null

    const nextCards = cards.map((c) =>
      c.id === runningWork.id
        ? {
            ...c,
            columnId: targetCol.id,
            stage: hasReviewer ? ('review' as const) : ('work' as const),
            executionState: hasReviewer ? ('running' as const) : ('done' as const),
            reviewSessionId,
            reviewFeedback: null,
            summary: `Published ${fileName} and verified tests on worktree.`,
            artifacts: [{ id: `art-${Date.now()}`, name: fileName, size: '3.1 KB' }],
          }
        : c,
    )

    setCards(nextCards)
    appendActivity(
      runningWork.id,
      `called submit_board_card (${fileName}) → moved to ${targetCol.name}`,
      { name: 'DevBot', initials: 'DB', tone: 'sky', type: 'bot' },
    )
    if (!hasReviewer && targetCol.category === 'done') {
      unlockDependents(runningWork.id, nextCards)
    }
    showToast(
      hasReviewer
        ? `DevBot submitted ${runningWork.key} → ReviewBot reviewing (${reviewSessionId})`
        : `DevBot submitted ${runningWork.key} → Done`,
    )
  }

  function simReviewerDecision(decision: 'approve' | 'request_changes') {
    const reviewingCard = allCardsInBoard.find(
      (c) => c.executionState === 'running' && c.stage === 'review',
    )

    if (!reviewingCard) {
      showToast('No ticket currently in active Review stage.')

      return
    }
    if (decision === 'approve') {
      const doneCol =
        boardColumns.find((c) => c.category === 'done') ?? boardColumns[boardColumns.length - 1]
      const nextCards = cards.map((c) =>
        c.id === reviewingCard.id
          ? {
              ...c,
              columnId: doneCol.id,
              executionState: 'done' as const,
              reviewFeedback: null,
            }
          : c,
      )

      setCards(nextCards)
      appendActivity(
        reviewingCard.id,
        `approved via review_board_card → moved to ${doneCol.name}`,
        { name: 'ReviewBot', initials: 'RB', tone: 'mint', type: 'bot' },
      )
      unlockDependents(reviewingCard.id, nextCards)
      showToast(`ReviewBot approved ${reviewingCard.key} → ${doneCol.name}`)
    } else {
      const startedCol = boardColumns.find((c) => c.category === 'started') ?? boardColumns[0]

      setCards((prev) =>
        prev.map((c) =>
          c.id === reviewingCard.id
            ? {
                ...c,
                columnId: startedCol.id,
                stage: 'work',
                executionState: 'running',
                reviewFeedback: 'Missing unit test for expired OAuth reset tokens.',
              }
            : c,
        ),
      )
      appendActivity(
        reviewingCard.id,
        `requested changes via review_board_card → returned to ${startedCol.name}`,
        { name: 'ReviewBot', initials: 'RB', tone: 'mint', type: 'bot' },
      )
      showToast(`ReviewBot requested changes on ${reviewingCard.key} → ${startedCol.name}`)
    }
  }

  return { simChiefAddColumn, simBotCreateTicket, simBotSubmitWork, simReviewerDecision }
}
