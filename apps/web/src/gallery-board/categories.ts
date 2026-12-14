import type { ColumnCategory } from './types'

export const CATEGORY_OPTIONS: { value: ColumnCategory; label: string }[] = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'unstarted', label: 'Todo / Unstarted' },
  { value: 'started', label: 'In Progress / Started' },
  { value: 'review', label: 'In Review' },
  { value: 'done', label: 'Done' },
  { value: 'canceled', label: 'Canceled' },
]
