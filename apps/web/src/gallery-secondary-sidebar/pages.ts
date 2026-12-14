export const pages = [
  {
    id: 'bot',
    label: 'Bot Chat',
    panel: 'Bot details',
    hint: 'Click the Bot name to open or close details.',
  },
  {
    id: 'group',
    label: 'Group Chat',
    panel: 'Group Chat summary',
    hint: 'Click the summary button in the title bar.',
  },
  {
    id: 'task',
    label: 'Task',
    panel: 'Task summary',
    hint: 'Click the summary button in the title bar.',
  },
  {
    id: 'bot-task',
    label: 'Bot Task',
    panel: 'Task summary',
    hint: 'The Task opened from a Bot chat has its own summary.',
  },
  {
    id: 'computers',
    label: 'Computers',
    panel: 'Runtime details',
    hint: 'Select a runtime from the list.',
  },
  {
    id: 'skills',
    label: 'Skills',
    panel: 'Skill details',
    hint: 'Select a skill; try the Team and Personal tabs.',
  },
  {
    id: 'memories',
    label: 'Memories',
    panel: 'Memory details',
    hint: 'Select a memory; try Personal, Team, Active and Removed.',
  },
  {
    id: 'audit',
    label: 'Audit Log',
    panel: 'Audit journal',
    hint: 'Select a task name, or switch to All events and open an event.',
  },
] as const

export type Page = (typeof pages)[number]['id']
export const views = [
  ['actual', 'Actual'],
  ['redesign', 'Redesign'],
  ['compare', 'Side by side'],
] as const

export type View = (typeof views)[number][0]
