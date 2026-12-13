import { useEffect } from 'react'
import { isNetworkError, parseAtlasError } from '../../api/errors'
import { accountScoped, readAccountStorage, writeAccountStorage } from '../../app/accountStorage'
import { t } from '../../i18n'
import { organizeProjectTask } from '../../lib/projectRegistry'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { applyChange } from '../channels/agentChanges'
import { toast } from '../ui/toast'
import type { AgentConversation } from '../../api'
import type { Item } from './types'

type Update = Parameters<typeof organizeProjectTask>[2]
type Target = Pick<Item, 'key' | 'projectOrganization' | 'lastActiveAt'>
type Action = { item: Target; changes: Update }
type Pending = {
  id: string
  retryAt: number
  sessionId: string
  expectedRevision: number
  changes: Pick<Update, 'order' | 'pinned' | 'snoozedUntil' | 'lastActiveAt'>
}
const duration = 5000
const pendingChanged = 'ngertiin:triage-pending'
const retrying = new Map<string, Promise<void>>()
const storageKey = (teamId: string) => 'ngertiin.code.pendingTriage.v1.' + teamId
const local = new Map<string, Pending[]>()

// Never deserialize commands for moving, settling or deleting a checkout.
function readPending(teamId: string): Pending[] {
  const key = storageKey(teamId)
  const value = readAccountStorage(key)

  if (!value) return local.get(accountScoped(key)) ?? []
  try {
    const entries = JSON.parse(value)

    if (!Array.isArray(entries)) return []

    return entries.filter(
      (row) =>
        typeof row?.id === 'string' &&
        typeof row.sessionId === 'string' &&
        Number.isSafeInteger(row.expectedRevision) &&
        (row.retryAt === undefined || Number.isSafeInteger(row.retryAt)) &&
        row.changes &&
        typeof row.changes === 'object' &&
        Object.keys(row.changes).every((name) =>
          ['pinned', 'order', 'snoozedUntil', 'lastActiveAt'].includes(name),
        ),
    )
  } catch {
    return []
  }
}
function persist(teamId: string, entries: Pending[]) {
  const key = storageKey(teamId)

  writeAccountStorage(key, JSON.stringify(entries))
  if (readAccountStorage(key) === null) local.set(accountScoped(key), entries)
  else local.delete(accountScoped(key))
  window.dispatchEvent(new Event(pendingChanged))
}
function replacePending(teamId: string, row: Pending, replace?: Pending) {
  const entries = readPending(teamId)
  const index = entries.findIndex((item) => item.id === row.id)

  if (index < 0) return false
  if (replace) entries[index] = replace
  else entries.splice(index, 1)
  persist(teamId, entries)

  return true
}
function patch(teamId: string, id: string, expected: number, update: Partial<AgentConversation>) {
  queryClient.setQueryData<AgentConversation[]>(queryKeys.agentSessions(teamId), (rows) =>
    rows?.map((row) =>
      row.sessionId === id && (row.projectOrganization?.revision ?? 0) === expected
        ? { ...row, ...update }
        : row,
    ),
  )
}
function retryableError(reason: unknown) {
  return isNetworkError(reason) || parseAtlasError(reason).code === 'API_UNAVAILABLE'
}

async function replay(teamId: string, owner: string) {
  let refresh = false

  for (const entry of readPending(teamId)) {
    if (!navigator.onLine || accountScoped(teamId) !== owner) break
    if (entry.retryAt > Date.now() || !readPending(teamId).some((row) => row.id === entry.id))
      continue
    const { sessionId, expectedRevision } = entry
    const changes = { ...entry.changes }

    // Do not revive a snooze that already ended while the browser was offline.
    if (changes.snoozedUntil && Date.parse(changes.snoozedUntil) <= Date.now()) {
      delete changes.lastActiveAt
      delete changes.snoozedUntil
    }
    try {
      if (Object.keys(changes).length) {
        const saved = await organizeProjectTask(teamId, sessionId, { ...changes, expectedRevision })

        if (accountScoped(teamId) !== owner) return
        patch(teamId, sessionId, expectedRevision, saved)
      }
    } catch (error) {
      if (accountScoped(teamId) !== owner) return
      if (retryableError(error)) break
      if (readPending(teamId).some((item) => item.id === entry.id)) {
        toast.apiError(t('Could not update task'), error)
      }
    }
    if (replacePending(teamId, entry)) refresh = true
  }
  if (refresh) void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
}

// A successful listing also covers reconnecting to a server while the device
// itself remained online. Concurrent windows use the same server CAS.
export function useTriageRetries(teamId: string, listedAt: number) {
  useEffect(() => {
    const owner = accountScoped(teamId)
    let timer: number | undefined
    let mounted = true

    function flush() {
      window.clearTimeout(timer)
      if (!mounted || !listedAt || !navigator.onLine || accountScoped(teamId) !== owner) return
      const entries = readPending(teamId)

      if (!entries.length) return
      const running = retrying.get(owner)

      if (running) {
        void running.then(() => {
          if (mounted) flush()
        })

        return
      }
      // Preserve Undo if the network returns while the toast is visible.
      const delay = Math.min(...entries.map((row) => row.retryAt ?? 0)) - Date.now()

      if (delay > 0) {
        timer = window.setTimeout(flush, Math.min(delay, 2147483647))

        return
      }
      const pending = replay(teamId, owner).finally(() => retrying.delete(owner))

      retrying.set(owner, pending)
    }
    flush()
    window.addEventListener('online', flush)
    window.addEventListener(pendingChanged, flush)

    return () => {
      mounted = false
      window.clearTimeout(timer)
      window.removeEventListener('online', flush)
      window.removeEventListener(pendingChanged, flush)
    }
  }, [teamId, listedAt])
}

export async function triage(teamId: string, actions: Action[], undo = false) {
  const key = queryKeys.agentSessions(teamId)
  const inverses: Action[] = []
  const failures: string[] = []
  const queued: (() => void)[] = []
  const owner = accountScoped(teamId)
  const results = await Promise.allSettled(
    actions.map(async ({ item, changes }) => {
      const before = item.projectOrganization
      const expected = before?.revision ?? 0
      const sessionId = item.key.slice('agent-session:'.length)
      const reversible = changes.projectId === undefined
      const retryable = reversible && changes.settled === undefined
      const inverse: Update = {
        ...(changes.pinned !== undefined ? { pinned: !!before?.pinned } : {}),
        ...(changes.order !== undefined ? { order: before?.order ?? null } : {}),
        ...(changes.snoozedUntil !== undefined
          ? {
              snoozedUntil:
                before?.snoozedUntil && Date.parse(before.snoozedUntil) > Date.now()
                  ? before.snoozedUntil
                  : null,
            }
          : {}),
        ...(changes.settled !== undefined ? { settled: !!before?.settledAt } : {}),
      }
      const queue = () => {
        const entries = readPending(teamId)
        const old = entries.find(
          (row) => row.sessionId === sessionId && row.expectedRevision === expected,
        )
        const pending: Pending = {
          id: crypto.randomUUID(),
          retryAt: Date.now() + duration,
          sessionId,
          expectedRevision: expected,
          changes: {
            ...old?.changes,
            ...changes,
            ...(changes.snoozedUntil ? { lastActiveAt: item.lastActiveAt } : {}),
          },
        }

        persist(teamId, [...entries.filter((row) => row.sessionId !== sessionId), pending])
        queued.push(() => {
          if (replacePending(teamId, pending, old))
            patch(teamId, sessionId, expected, { projectOrganization: before })
        })
      }

      if (retryable) {
        patch(teamId, sessionId, expected, {
          projectOrganization: {
            ...before,
            ...(changes.pinned !== undefined ? { pinned: changes.pinned } : {}),
            ...(changes.order !== undefined ? { order: changes.order ?? undefined } : {}),
            ...(changes.snoozedUntil !== undefined
              ? {
                  snoozedUntil: changes.snoozedUntil,
                  snoozedAt: changes.snoozedUntil ? new Date().toISOString() : null,
                }
              : {}),
          },
        })
        if (!navigator.onLine) return queue()
      }
      const saved = await organizeProjectTask(teamId, sessionId, {
        ...changes,
        expectedRevision: expected,
      }).catch((error) => {
        if (retryable && retryableError(error) && owner === accountScoped(teamId)) return queue()
        if (retryable) patch(teamId, sessionId, expected, { projectOrganization: before })
        throw error
      })

      if (!saved || owner !== accountScoped(teamId)) return
      patch(teamId, sessionId, expected, saved)
      applyChange(queryClient, { teamId, sessionId })
      if (reversible && !(changes.settled && before?.settledAt))
        inverses.push({
          item: { key: item.key, projectOrganization: saved.projectOrganization },
          changes: inverse,
        })
    }),
  )
  const failed = results.find((result) => result.status === 'rejected')

  if (failed?.status === 'rejected') {
    results.forEach((result, index) => {
      if (result.status === 'rejected') failures.push(actions[index]!.item.key)
    })
    toast.apiError(t('Could not update task'), failed.reason)
  }
  if (!undo && (inverses.length || queued.length)) {
    const deadline = Date.now() + duration

    toast.success(
      queued.length ? t('Will update when online') : t('Task organization updated'),
      undefined,
      {
        timeoutMs: duration,
        dedupe: false,
        action: {
          label: t('Undo'),
          onClick: () => {
            if (owner !== accountScoped(teamId) || Date.now() > deadline) return
            for (const cancel of queued) cancel()
            if (inverses.length) void triage(teamId, inverses, true)
          },
        },
      },
    )
  }
  if (!queued.length) void queryClient.invalidateQueries({ queryKey: key })

  return failures
}
