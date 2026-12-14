import { BoardTicketDetail } from './BoardTicketDetail'
import { PROJECTS } from './types'

import { useGalleryBoard } from './useGalleryBoard.ts'
import { ToastBanner, TaskPreviewModal } from './BoardOverlays'
import { BoardTopBar } from './BoardTopBar'
import { BoardCanvas } from './BoardCanvas'
import { BoardSimulator } from './BoardSimulator'
import { BoardDialogs } from './BoardDialogs'

export function BoardPrototypeApp() {
  const model = useGalleryBoard()
  const {
    boards,
    columns,
    setSelectedCardId,
    toast,
    taskPreview,
    setTaskPreview,
    showToast,
    activeBoard,
    boardColumns,
    allCardsInBoard,
    boardCards,
    selectedCard,
    handleUpdateCard,
    handleStartCard,
    handleStopCard,
    handleResumeCard,
    handleMoveCardColumn,
    handleMoveCardBoard,
    handleDeleteCard,
    handleAddComment,
  } = model

  // Full-Page Ticket Detail View
  if (selectedCard) {
    const idx = boardCards.findIndex((c) => c.id === selectedCard.id)

    return (
      <>
        <BoardTicketDetail
          board={activeBoard}
          allBoards={boards}
          columns={boardColumns}
          allColumns={columns}
          boardCards={allCardsInBoard}
          card={selectedCard}
          cardIndex={idx >= 0 ? idx : 0}
          totalCards={boardCards.length}
          onBack={() => setSelectedCardId(null)}
          onNavigate={(delta) => {
            const next = boardCards[idx + delta]

            if (next) setSelectedCardId(next.id)
          }}
          onSelectCard={(id) => setSelectedCardId(id)}
          onUpdateCard={handleUpdateCard}
          onMoveCardColumn={(cardId, colId) => handleMoveCardColumn(cardId, colId)}
          onMoveCardBoard={handleMoveCardBoard}
          onStartCard={(cardId) => handleStartCard(cardId)}
          onStopCard={handleStopCard}
          onResumeCard={handleResumeCard}
          onDeleteCard={handleDeleteCard}
          onAddComment={handleAddComment}
          onOpenTask={(sessionId, title, kind) => {
            const proj = PROJECTS.find((p) => p.id === selectedCard.projectId)

            setTaskPreview({ sessionId, title, kind, projectName: proj?.name ?? null })
          }}
          onDownloadArtifact={(name) => showToast(`Downloading deliverable "${name}"…`)}
        />
        {toast && <ToastBanner message={toast} />}
        {taskPreview && (
          <TaskPreviewModal preview={taskPreview} onClose={() => setTaskPreview(null)} />
        )}
      </>
    )
  }

  // Kanban Board View
  return (
    <div className="flex h-screen flex-col overflow-hidden bg-surface-canvas text-primary">
      <BoardTopBar model={model} />

      <BoardCanvas model={model} />

      <BoardSimulator model={model} />

      <BoardDialogs model={model} />

      {toast && <ToastBanner message={toast} />}
    </div>
  )
}
