import { useEffect, useRef, useState } from 'react'

import { api } from '../../api.ts'
import { forgetSessionVisits, readSessionHistory } from '../../lib/sessionHistory.ts'

import type { AgentConversation } from '../../api.ts'
import type { TeamMember } from '../../types'

export type SessionResult = { conversation: AgentConversation; openedAt?: number }

/**
 * The last recently-opened list per person and team, so ⌘K opens on it at once
 * and refreshes in place instead of opening empty and growing.
 */
const recentCache = new Map<string, SessionResult[]>()

/** Mounted per query: an obsolete request can never populate a newer search. */
export function useSearchResults(
  teamId: string,
  userId: string,
  mode: 'sessions' | 'people',
  query: string,
  loadPeople: () => Promise<TeamMember[]>,
  ownerId?: string,
) {
  const recent = mode === 'sessions' && !query && !ownerId
  const cacheKey = `${userId}:${teamId}`
  const cached = recent ? recentCache.get(cacheKey) : undefined
  const [sessions, setSessions] = useState<SessionResult[]>(cached ?? [])
  const [people, setPeople] = useState<TeamMember[]>([])
  const [loading, setLoading] = useState(!cached)
  const [error, setError] = useState(false)
  const [cursor, setCursor] = useState<string | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [retry, setRetry] = useState(0)
  const moreInFlight = useRef(false)
  const mounted = useRef(false)

  useEffect(() => {
    let cancelled = false

    mounted.current = true
    async function load() {
      if (mode === 'people') {
        const members = await loadPeople()

        if (!cancelled)
          setPeople(
            members.filter(
              (member) =>
                !member.removedAt &&
                `${member.name} ${member.email}`
                  .toLocaleLowerCase()
                  .includes(query.toLocaleLowerCase()),
            ),
          )
      } else if (recent) {
        // Persist IDs only, and recheck access before showing any metadata. Use
        // the raw API so previewing a result doesn't mark its messages read.
        const visits = readSessionHistory(userId, teamId)
        const { conversations } = visits.length
          ? await window.api.agentGetRecentConversations(
              teamId,
              visits.map((visit) => visit.sessionId),
            )
          : { conversations: [] }

        if (cancelled) return
        const readable = new Map(conversations.map((row) => [row.sessionId, row]))

        // Deleted, or no longer theirs: drop it rather than ask again on every open.
        forgetSessionVisits(
          userId,
          teamId,
          visits.flatMap(({ sessionId }) => (readable.has(sessionId) ? [] : [sessionId])),
        )
        const shown = visits.flatMap(({ sessionId, openedAt }) => {
          const conversation = readable.get(sessionId)

          return conversation && !conversation.archivedAt && !conversation.triggerRun
            ? [{ conversation, openedAt }]
            : []
        })

        recentCache.set(cacheKey, shown)
        setSessions(shown)
      } else {
        const page = await api.agentListConversations(teamId, {
          scope: 'team',
          ownerId,
          search: query || undefined,
          archived: 'exclude',
          limit: 30,
        })

        if (cancelled) return
        setSessions(page.conversations.map((conversation) => ({ conversation })))
        setCursor(page.hasMore ? page.nextCursor : null)
      }
    }
    void load()
      .catch(() => {
        if (!cancelled) setError(true)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      mounted.current = false
    }
  }, [teamId, userId, mode, query, ownerId, recent, retry, loadPeople, cacheKey])

  async function loadMore() {
    if (!cursor || moreInFlight.current) return
    moreInFlight.current = true
    setLoadingMore(true)
    setError(false)
    try {
      const page = await api.agentListConversations(teamId, {
        scope: 'team',
        ownerId,
        search: query || undefined,
        archived: 'exclude',
        limit: 30,
        cursor,
      })

      if (!mounted.current) return
      setSessions((previous) => {
        const seen = new Set(previous.map((item) => item.conversation.sessionId))

        return [
          ...previous,
          ...page.conversations
            .filter((item) => !seen.has(item.sessionId))
            .map((conversation) => ({ conversation })),
        ]
      })
      setCursor(page.hasMore ? page.nextCursor : null)
    } catch {
      if (mounted.current) setError(true)
    } finally {
      moreInFlight.current = false
      if (mounted.current) setLoadingMore(false)
    }
  }

  return {
    sessions,
    people,
    loading,
    error,
    recent,
    hasMore: Boolean(cursor),
    loadingMore,
    loadMore,
    retry: () => {
      if (cursor) {
        void loadMore()

        return
      }
      setLoading(true)
      setError(false)
      setRetry((value) => value + 1)
    },
  }
}
