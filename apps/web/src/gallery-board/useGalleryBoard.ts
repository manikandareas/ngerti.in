import { useBoardDrafts, useBoardSelection } from './useBoardDrafts.ts'
import { executionActions } from './executionActions.ts'
import { ticketActions } from './ticketActions.ts'
import { columnActions } from './columnActions.ts'
import { simulationActions } from './simulationActions.ts'

export function useGalleryBoard() {
  const drafts = useBoardDrafts()
  const selection = useBoardSelection(drafts)
  const execution = executionActions(drafts, selection)
  const tickets = ticketActions(drafts, selection, execution)
  const structure = columnActions(drafts, selection)
  const simulation = simulationActions(drafts, selection, execution)

  return { ...drafts, ...selection, ...execution, ...tickets, ...structure, ...simulation }
}

export type GalleryBoardModel = ReturnType<typeof useGalleryBoard>
