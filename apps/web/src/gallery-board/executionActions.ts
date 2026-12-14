import { BOTS, PROJECTS } from './types'
import type { BoardCard } from './types'

import { useBoardDrafts, useBoardSelection } from './useBoardDrafts.ts'

export function executionActions(
  drafts: ReturnType<typeof useBoardDrafts>,
  selection: ReturnType<typeof useBoardSelection>,
) {
  const { columns, cards, setCards } = drafts
  const { showToast } = selection

  function isCardDone(card: BoardCard): boolean {
    const col = columns.find((c) => c.id === card.columnId)

    return col?.category === 'done' || card.executionState === 'done'
  }

  function hasUnfinishedDeps(card: BoardCard, currentCards = cards): boolean {
    return card.dependencyIds.some((depId) => {
      const dep = currentCards.find((c) => c.id === depId)

      return dep ? !isCardDone(dep) : false
    })
  }

  function appendActivity(
    cardId: string,
    body: string,
    author?: {
      name: string
      initials: string
      tone: BoardCard['comments'][number]['authorTone']
      type: 'user' | 'bot'
    },
  ) {
    const actor = author ?? {
      name: 'Vito Manik',
      initials: 'VM',
      tone: 'sky' as const,
      type: 'user' as const,
    }

    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? {
              ...c,
              comments: [
                ...c.comments,
                {
                  id: `act-${crypto.randomUUID()}`,
                  kind: 'activity',
                  authorType: actor.type,
                  authorId: actor.name,
                  authorName: actor.name,
                  authorInitials: actor.initials,
                  authorTone: actor.tone,
                  body,
                  createdAt: 'Just now',
                },
              ],
            }
          : c,
      ),
    )
  }

  function handleUpdateCard(cardId: string, patch: Partial<BoardCard>, activityText?: string) {
    setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, ...patch } : c)))
    if (activityText) appendActivity(cardId, activityText)
  }

  function handleStartCard(cardId: string, viaAutoStart = false) {
    const target = cards.find((c) => c.id === cardId)

    if (!target) return
    if (!target.assigneeBotId) {
      showToast(
        viaAutoStart
          ? `Moved ${target.key} — assign a Bot first to auto-start.`
          : `Assign a Bot to ${target.key} before starting.`,
      )

      return
    }
    if (hasUnfinishedDeps(target)) {
      setCards((prev) =>
        prev.map((c) => (c.id === cardId ? { ...c, executionState: 'waiting_deps' } : c)),
      )
      appendActivity(cardId, 'queued — waiting on prerequisites to finish')
      showToast(`${target.key} queued: waiting on prerequisites`)

      return
    }
    const bot = BOTS.find((b) => b.id === target.assigneeBotId)
    const project = PROJECTS.find((p) => p.id === target.projectId)
    const sessionId = target.workSessionId ?? `task-${crypto.randomUUID().slice(0, 8)}`
    const createdNow = !target.workSessionId

    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? {
              ...c,
              executionState: 'running',
              stage: 'work',
              workSessionId: sessionId,
              blocker: null,
            }
          : c,
      ),
    )
    appendActivity(
      cardId,
      createdNow
        ? `started execution → created Task ${sessionId}${project ? ' (Project: ' + project.name + ')' : ''}${viaAutoStart ? ' via autoStart' : ''}`
        : `resumed Task ${sessionId}`,
      bot
        ? { name: bot.name, initials: bot.initials, tone: bot.avatarTone, type: 'bot' }
        : undefined,
    )
    showToast(
      createdNow
        ? `${bot?.name ?? 'Bot'} started ${target.key} → ${sessionId}`
        : `${bot?.name ?? 'Bot'} resumed ${target.key}`,
    )
  }

  function handleStopCard(cardId: string) {
    const target = cards.find((c) => c.id === cardId)

    if (!target) return
    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? {
              ...c,
              executionState: 'blocked',
              blocker: 'Stopped manually by user.',
            }
          : c,
      ),
    )
    appendActivity(cardId, 'stopped Bot execution')
    showToast(`Stopped ${target.key}`)
  }

  function handleResumeCard(cardId: string, info: string) {
    const target = cards.find((c) => c.id === cardId)

    if (!target) return
    const bot = BOTS.find((b) => b.id === target.assigneeBotId)
    const sessionId = target.workSessionId ?? `task-${crypto.randomUUID().slice(0, 8)}`

    setCards((prev) =>
      prev.map((c) =>
        c.id === cardId
          ? {
              ...c,
              executionState: 'running',
              workSessionId: sessionId,
              blocker: null,
            }
          : c,
      ),
    )
    appendActivity(cardId, info ? `resumed with info: "${info}"` : 'resumed execution')
    showToast(`Resumed ${target.key} with ${bot?.name ?? 'Bot'}`)
  }

  function unlockDependents(completedCardId: string, nextCards: BoardCard[]) {
    const waiting = nextCards.filter(
      (c) =>
        c.executionState === 'waiting_deps' &&
        c.dependencyIds.includes(completedCardId) &&
        !hasUnfinishedDeps(c, nextCards),
    )

    if (!waiting.length) return
    for (const depCard of waiting) {
      const sessionId = depCard.workSessionId ?? `task-${crypto.randomUUID().slice(0, 8)}`

      setCards((prev) =>
        prev.map((c) =>
          c.id === depCard.id ? { ...c, executionState: 'running', workSessionId: sessionId } : c,
        ),
      )
      appendActivity(depCard.id, `prerequisites completed → auto-started Task ${sessionId}`)
      showToast(`Unlocked ${depCard.key} → started ${sessionId}`)
    }
  }

  return {
    appendActivity,
    handleUpdateCard,
    handleStartCard,
    handleStopCard,
    handleResumeCard,
    unlockDependents,
  }
}
