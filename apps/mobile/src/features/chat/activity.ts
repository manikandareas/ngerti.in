import { copy } from '../../copy'

import type { AgentConversation } from '../../../../web/src/api/agent-types'

const DONE = ['completed', 'failed', 'cancelled']

/** What a run is doing now, in plain words. The runtime reports tools, not a plan. */
export function activityOf({ runtimeState }: AgentConversation): string {
  if (runtimeState?.phase === 'waiting_for_input') return copy().chat.asks
  const words: Record<string, string> = copy().activity
  const tool = runtimeState?.tools?.findLast(({ status }) => !DONE.includes(status ?? ''))

  return words[tool?.kind ?? 'other'] ?? words.other
}

const KINDS: [string, RegExp][] = [
  ['fetch', /web|fetch|browser|http/i],
  ['execute', /bash|exec|shell|command|terminal/i],
  ['search', /grep|glob|search|find|list/i],
  ['edit', /edit|write|patch|create/i],
  ['read', /read|open|view|(?:cat$)/i],
  ['think', /think|plan/i],
]

/** The kind of a step that a transcript knows only by its tool's name. */
export const kindOf = (tool: string): string =>
  KINDS.find(([, like]) => like.test(tool))?.[0] ?? 'other'

export const stepWords = (kind: string): string => {
  const words: Record<string, string> = copy().activity

  return words[kind] ?? words.other
}
