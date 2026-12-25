import { createContext } from 'react'

/** What a swipe on this row does, so the row can offer it to a screen reader. */
export const RowActions = createContext<{ label: string; run: () => void } | null>(null)
