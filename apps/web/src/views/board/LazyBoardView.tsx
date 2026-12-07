import { lazy } from 'react'

export const LazyBoardView = lazy(() =>
  import('../BoardView').then((mod) => ({ default: mod.BoardView })),
)
