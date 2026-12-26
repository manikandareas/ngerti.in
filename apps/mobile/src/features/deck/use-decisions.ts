import { skipToken, useQueries } from '@tanstack/react-query'
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'

import { ApiError } from '../../api/client'
import { everyPage, useConversations, useSession, useTeamQuery } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { servers } from '../../api/servers'
import { apiFor } from '../../api/use-server'
import { useNow } from '../../kit/use-now'
import { afterDelivery } from '../../system/offer'

import { SNOOZE_MS, answerCall, byUrgency, mergeDecisions } from './decisions'
import { createHeldAnswer } from './held-answer'

import type { Choice, Decision, PendingPermission, SignIn } from './decisions'
import type { Answer } from './held-answer'
import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { Server } from '../../api/servers'

const POLL_MS = 5_000
const CALM_MS = 30_000

/** `offline`: not sent, the card is back. The other two: the server took no answer any more. */
export type Failure = 'offline' | 'expired' | 'elsewhere'
type SignIns = { enabled: boolean; requests: SignIn[] }
type Mark = { decision: Decision; server: Server } & (
  | { state: 'held' | Failure }
  /** Sent. The lists may show it a moment longer; a question that was put off comes back. */
  | { state: 'sent'; until: number }
)

// One for the whole app: two screens show the same cards.
let marks: ReadonlyMap<string, Mark> = new Map()
const listeners = new Set<() => void>()

const scoped = (id: string, key: string) => `${id}/${key}`

function setMark(key: string, mark?: Mark) {
  if (mark && (!servers.list().includes(mark.server) || !servers.signedIn(mark.server.id))) return
  const next = new Map(marks)

  if (mark) next.set(key, mark)
  else next.delete(key)
  marks = next
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
  }
}

const refetch = ({ id, teamId }: Server, { sessionId }: Decision) =>
  Promise.all(
    [
      keys.conversations(id, teamId),
      keys.decisions(id, teamId),
      keys.signIns(id, teamId),
      keys.permissions(id, sessionId),
    ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  )

/** Whether the lists, as last read, still show it. */
function stillWaits({ id, teamId }: Server, { key, sessionId }: Decision): boolean {
  const conversations = [keys.conversations(id, teamId), keys.decisions(id, teamId)].flatMap(
    (queryKey) => queryClient.getQueryData<AgentConversation[]>(queryKey) ?? [],
  )
  const waits = queryClient.getQueryData<PendingPermission[]>(keys.permissions(id, sessionId))
  const logins = queryClient.getQueryData<SignIns>(keys.signIns(id, teamId))
  const listed = mergeDecisions(
    { conversations, permissions: { [sessionId]: waits ?? [] }, signIns: logins?.requests ?? [] },
    Date.now(),
  )

  return listed.some((decision) => decision.key === key)
}

async function send({ key, decision, choice, server }: Answer): Promise<void> {
  const call = answerCall(decision, choice, Date.now())
  const mark = { decision, server }

  if (!call) return setMark(key)
  try {
    await apiFor(server).send('POST', call.path, call.body)
    if (choice.kind !== 'snooze') afterDelivery({ server })
    setMark(key, {
      ...mark,
      state: 'sent',
      until: choice.kind === 'snooze' ? Date.now() + SNOOZE_MS : Infinity,
    })
    void refetch(server, decision)
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 409)) {
      setMark(key, { ...mark, state: 'offline' })

      return void refetch(server, decision)
    }
    // The lists tell a decision that is gone from one that only changed.
    await refetch(server, decision)
    const late = (decision.expiresAt ?? Infinity) <= Date.now()
    const gone = late ? 'expired' : 'elsewhere'

    setMark(key, { ...mark, state: stillWaits(server, decision) ? 'offline' : gone })
  }
}

const held = createHeldAnswer(send)

servers.subscribe(() => {
  for (const [key, { server }] of marks) {
    if (servers.list().includes(server) && servers.signedIn(server.id)) continue
    held.undo(key)
    setMark(key)
  }
})

AppState.addEventListener('change', (status) => {
  if (status !== 'active') void held.flush()
})

/** The listed cards as this phone's own answers leave them. */
function shown(
  answers: ReadonlyMap<string, Mark>,
  listed: Decision[],
  server: string | undefined,
  now: number,
) {
  const failed: Partial<Record<string, Failure>> = {}
  const decisions = listed.filter(({ key }) => {
    const mark = server ? answers.get(scoped(server, key)) : undefined

    if (mark?.state === 'held') return false
    if (mark?.state === 'sent') return mark.until <= now
    // Refused, yet it still waits: it changed, and this is how it is now.
    if (mark) failed[key] = 'offline'

    return true
  })

  for (const { state, decision, server: from } of answers.values()) {
    const { key } = decision

    if (from.id !== server || (state !== 'expired' && state !== 'elsewhere') || key in failed)
      continue
    failed[key] = state
    decisions.push(decision)
  }

  decisions.sort(byUrgency)

  return { decisions, failed }
}

const waitsForCommand = ({ isOwner, runtimeState }: AgentConversation) =>
  isOwner !== false && !!runtimeState?.requests?.some(({ kind }) => kind === 'agent-permission')

function usePermissions(rows: AgentConversation[]) {
  const session = useSession()
  const waiting = rows.filter(waitsForCommand).map(({ sessionId }) => sessionId)

  return useQueries({
    queries: waiting.map((sessionId) => ({
      queryKey: keys.permissions(session?.server.id ?? '', sessionId),
      queryFn: session
        ? async () =>
            (
              await session.api.get<{ permissions: PendingPermission[] }>(
                `/agent/conversations/${encodeURIComponent(sessionId)}/permissions`,
                { teamId: session.server.teamId },
              )
            ).permissions
        : skipToken,
      refetchInterval: POLL_MS,
      // A command can hold what must never reach the disk.
      meta: { secret: true },
    })),
    combine: (results) => ({
      loading: results.some((result) => result.isLoading),
      bySession: Object.fromEntries(
        waiting.map((sessionId, i) => [sessionId, results[i]?.data ?? []]),
      ),
    }),
  })
}

/** Everything that waits for this person, and how to answer it. Every screen sees the same list. */
export function useDecisions(): {
  decisions: Decision[]
  /** Without the cards that only say what happened: what every other screen counts. */
  waiting: Decision[]
  loading: boolean
  answer: (decision: Decision, choice: Choice) => void
  undo: (key: string) => boolean
  /** Its answer went another way, as a secret does. */
  settle: (decision: Decision) => void
  failed: Partial<Record<string, Failure>>
} {
  const session = useSession()
  const conversations = useConversations()
  // Also lists the runs of a Routine, which the conversations leave out.
  const asking = useTeamQuery({
    key: keys.decisions,
    read: (api, teamId) =>
      everyPage(api, {
        teamId,
        scope: 'mine',
        pendingDecision: true,
        includeOnboarding: true,
        archived: 'exclude',
        limit: 100,
      }),
  })
  // Sends no events. `enabled` is false on a server without website sign-in.
  const signIns = useTeamQuery({
    key: keys.signIns,
    read: async (api, teamId): Promise<SignIns> => {
      const { enabled, requests } = await api.get<{
        enabled: boolean
        requests: Omit<SignIn, 'teamId'>[]
      }>(`/teams/${encodeURIComponent(teamId)}/credential-access`)

      return { enabled, requests: requests.map((request) => ({ ...request, teamId })) }
    },
    every: (data) => (data?.enabled ? POLL_MS : false),
    secret: true,
  })
  const rows = useMemo(() => {
    // The last one stays: only the conversations are read again while something runs.
    const all = [...(asking.data ?? []), ...(conversations.data ?? [])]

    return [...new Map(all.map((row) => [row.sessionId, row])).values()]
  }, [conversations.data, asking.data])
  const { bySession, loading } = usePermissions(rows)
  const logins = signIns.data?.requests
  const now = useNow(rows.some(waitsForCommand) || logins?.length ? POLL_MS : CALM_MS)
  const answers = useSyncExternalStore(subscribe, () => marks)
  const listed = useMemo(
    () =>
      mergeDecisions({ conversations: rows, permissions: bySession, signIns: logins ?? [] }, now),
    [rows, bySession, logins, now],
  )
  const { decisions, failed } = useMemo(
    () => shown(answers, listed, session?.server.id, now),
    [answers, listed, session, now],
  )
  const waiting = useMemo(
    () => decisions.filter(({ key }) => !failed[key] || failed[key] === 'offline'),
    [decisions, failed],
  )
  const answer = useCallback(
    (decision: Decision, choice: Choice) => {
      const { key, expiresAt } = decision

      if (!session) return
      const id = scoped(session.server.id, key)

      if (marks.get(id)?.state === 'held') return
      // This card only said what happened. Any answer puts it away.
      if (failed[key] === 'expired' || failed[key] === 'elsewhere') return setMark(id)
      if (!answerCall(decision, choice, Date.now())) return
      setMark(id, { decision, server: session.server, state: 'held' })
      held.hold({ key: id, decision, choice, server: session.server }, expiresAt)
    },
    [session, failed],
  )

  const settle = useCallback(
    (decision: Decision) => {
      if (!session) return
      const { server } = session

      setMark(scoped(server.id, decision.key), { decision, server, state: 'sent', until: Infinity })
      void refetch(session.server, decision)
    },
    [session],
  )

  return {
    decisions,
    waiting,
    loading: conversations.isPending || asking.isPending || loading,
    answer,
    undo: (key) => !!session && undo(scoped(session.server.id, key)),
    settle,
    failed,
  }
}

function undo(key: string): boolean {
  if (!held.undo(key)) return false
  setMark(key)

  return true
}
