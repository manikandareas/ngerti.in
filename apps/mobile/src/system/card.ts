import { identifier, record } from './payload'

const PHASES = ['running', 'approval', 'done', 'stopped', 'unavailable'] as const
const STEPS = ['think', 'read', 'edit', 'execute', 'search', 'fetch', 'other'] as const

export type TurnSession = {
  id: string
  teamId: string
  title: string
  phase: (typeof PHASES)[number]
  activity: (typeof STEPS)[number]
  startedAt?: number
  face?: string
}

export type TurnCard = {
  server?: string
  accountId?: string
  sessions: TurnSession[]
  more: number
  active: number
  asOf?: number
}

const known = <T extends string>(list: readonly T[], value: unknown, fallback: T): T =>
  list.find((entry) => entry === value) ?? fallback
const count = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0
const MAX_ROWS = 3
const MAX_BYTES = 8192

/** Validate fields individually. No message, tool arguments or paths reach the widget process. */
export function readCard(text: string): TurnCard | null {
  if (typeof text !== 'string' || text.length > MAX_BYTES) return null
  try {
    const value: unknown = JSON.parse(text)

    if (!record(value) || !Array.isArray(value.sessions)) return null
    const sessions: TurnSession[] = []

    for (const row of value.sessions.slice(0, MAX_ROWS)) {
      if (
        !record(row) ||
        !identifier(row.id) ||
        !identifier(row.teamId) ||
        typeof row.title !== 'string'
      )
        return null
      const first = sessions.length === 0
      const startedAt = count(row.startedAt)
      const face =
        first &&
        typeof row.face === 'string' &&
        /^data:image\/png;base64,iVBORw0KGgo[\w+/=]{8,2500}$/.test(row.face)
          ? row.face
          : undefined

      sessions.push({
        id: row.id,
        teamId: row.teamId,
        title: Array.from(row.title).slice(0, 60).join(''),
        phase: known(PHASES, row.phase, 'unavailable'),
        activity: known(STEPS, row.activity, 'other'),
        ...(startedAt && startedAt < 1e11 ? { startedAt } : {}),
        ...(face ? { face } : {}),
      })
    }

    return {
      ...(typeof value.server === 'string' && identifier(value.accountId)
        ? { server: value.server, accountId: value.accountId }
        : {}),
      sessions,
      more: count(value.more) + Math.max(0, value.sessions.length - MAX_ROWS),
      active: count(value.active),
      ...(count(value.asOf) ? { asOf: count(value.asOf) } : {}),
    }
  } catch {
    return null
  }
}

/** A dismissed Android card stays dismissed while this set of runs is still in progress. */
export function runIds(card: TurnCard): string[] {
  return card.sessions
    .filter(({ phase }) => phase === 'running' || phase === 'approval')
    .map(({ id, startedAt }) => `${id}:${String(startedAt ?? 0)}`)
}

export type DisplayState = { runs: string[]; dismissed: boolean; asOf?: number }

/** A late FCM message cannot revive a finished card or cancel a newer one. */
export function staleCard(card: TurnCard, previous: DisplayState | null) {
  if (!previous?.asOf) return false

  return (
    !card.asOf ||
    card.asOf < previous.asOf ||
    (card.asOf === previous.asOf && previous.runs.length === 0 && card.active > 0)
  )
}

/** Reordering or finishing a row must not undo dismissal of the remaining runs. */
export function nextDisplay(
  card: TurnCard,
  previous: DisplayState | null,
  visible: boolean,
): DisplayState {
  const runs = runIds(card)
  const newRun = runs.some((key) => {
    const at = key.lastIndexOf(':')
    const starting = `${key.slice(0, at)}:0`

    return !previous?.runs.includes(key) && !previous?.runs.includes(starting)
  })
  const dismissed = !!previous && !visible && !newRun

  return { runs, dismissed, asOf: card.asOf }
}

export function cardLink(card: TurnCard) {
  const first = card.sessions[0]

  if (!first || !card.server || !card.accountId) return 'ngertiin:///'
  const query = new URLSearchParams({
    server: card.server,
    accountId: card.accountId,
    teamId: first.teamId,
    sessionId: first.id,
  })

  return `ngertiin://turn?${query.toString()}`
}
