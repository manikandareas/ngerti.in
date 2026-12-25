import { botOf, byId, isBot } from '../chat/bots'

import type { AgentConversation } from '../../../../web/src/api/agent-types'

type Row = AgentConversation

/** Who can be given a Task: the Chief of Staff first, then who worked most recently. */
export function crew(rows: readonly Row[]): Row[] {
  const known = byId(rows)
  const last = new Map<string, number>()

  for (const row of rows) {
    const bot = botOf(row, known)?.sessionId

    if (bot) last.set(bot, Math.max(last.get(bot) ?? 0, Date.parse(row.lastActiveAt)))
  }

  return rows
    .filter((row) => isBot(row) && !row.archivedAt && !row.readOnly)
    .sort(
      (a, b) =>
        Number(Boolean(b.isChiefOfStaff)) - Number(Boolean(a.isChiefOfStaff)) ||
        (last.get(b.sessionId) ?? 0) - (last.get(a.sessionId) ?? 0),
    )
}

/** The first one sits in the middle, the next ones beside it. */
const ORDER = [2, 1, 3, 0, 4]

/** Who sits on each of the five seats around the Talk button. */
export const seated = (bots: readonly Row[]): (Row | undefined)[] =>
  ORDER.map((_, seat) => bots[ORDER.indexOf(seat)])
