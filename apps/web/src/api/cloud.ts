import {
  skipToken,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useRef } from 'react'

import { useCurrentUser } from '../hooks/useCurrentUser'
import { request, withQuery, workspaceError, workspaceFetch } from '../workspace-request'

import { cloudChanging } from './cloud-operation'

import type { CloudOperation } from './cloud-operation'

export type CloudUnit = 'ai_nano_usd' | 'computer_seconds'
export type CloudSource = 'chat' | 'task' | 'routine'
export type CloudSelection = { connectionId: string; revision: number; version: string }
export type CloudMeter = {
  unit: CloudUnit
  included: number
  unlimitedSpent?: number
  unlimited?: boolean
  posted: number
  spent: number
  held: number
  available: number
  threshold: number | null
}
export type CloudSummary = {
  version: 1
  revision: number
  asOf: string
  teamName: string
  seat: 'active' | 'expired' | 'unassigned' | 'suspended' | 'unfunded'
  trial?: 'pending' | 'granted'
  payer: string | null
  period: { id: string; start: string; end: string; plan: string; tariff: string } | null
  computer: {
    id?: string
    runtimeId?: string
    state: string
    generation: number
    retentionUntil: string | null
    idleUntil?: string | null
    hardStop?: string | null
    canPause?: boolean
    canResume?: boolean
  } | null
  operations?: CloudOperation[]
  routines: { id: string; sessionId: string; name: string; enabled: boolean; ref: string | null }[]
  offer: {
    connectionId: string
    version: string
    accepted: boolean
    decisionRevision: number
    processor: string
    location: string
    model: string
    runtimeId: string | null
    limits: { input: number; output: number; credits: number; minutes: number }
  } | null
  meters: CloudMeter[]
  capabilities: { aiFunded: boolean; computerFunded: boolean; consentRequired: boolean }
  actions: { requestAccess: boolean; managedAI: boolean; provision: boolean; checkout: boolean }
  accessRequested: boolean
  pendingSince: string | null
  stoppedRun: {
    source: CloudSource
    spent: number
    ref: string | null
    reason:
      'stopping' | 'usage_pending' | 'run_limit_reached' | 'managed_ai_exhausted' | 'interrupted'
  } | null
  activeRun: { source: CloudSource; spent: number; cutoff: string; sessionId: string } | null
  notices?: { ref: string; reason: string; at: string; action: 'review_routine' }[]
}
export type CloudEntry = {
  id: string
  ref: string | null
  at: string
  confirmedAt: string | null
  unit: CloudUnit
  source: CloudSource | 'computer'
  state: 'reserved' | 'dispatching' | 'pending' | 'settled' | 'released' | 'lost'
  reserved: number
  charged: number | null
  released: number
  reversed: number
  pendingUntil: string | null
  seconds: number | null
  model: string | null
  usage: { cached: number; uncached: number; output: number } | null
}
export type CloudAction =
  | 'access-requests'
  | 'ai-consent'
  | 'starts'
  | `computers/${string}/pause`
  | `operations/${string}/${'cancel' | 'notify'}`
export type CloudPage = { entries: CloudEntry[]; next: string | null }
const path = (team: string, action: string) => `/teams/${encodeURIComponent(team)}/cloud/${action}`
const key = (team: string, user?: string) => ['cloud', team, user] as const

export function useCloud(teamId?: string, active = false) {
  const client = useQueryClient()
  const user = useCurrentUser()
  const enabled = Boolean(teamId && user?.cloudEnabled)
  const query = useQuery({
    queryKey: [...key(teamId ?? '', user?.id), 'summary'],
    queryFn: teamId
      ? ({ signal }) =>
          request<CloudSummary>(path(teamId, 'summary'), 'GET', undefined, 15000, signal)
      : skipToken,
    enabled,
    staleTime: 10000,
    retry: false,
    refetchInterval: ({ state }) => (active || cloudChanging(state.data) ? 5000 : 30000),
    refetchOnWindowFocus: 'always',
  })

  function refreshPlan() {
    if (enabled && teamId) return client.invalidateQueries({ queryKey: key(teamId, user?.id) })
  }

  return { ...query, enabled, data: enabled ? query.data : undefined, refreshPlan }
}

export function cloudSelection(summary: CloudSummary): CloudSelection | undefined {
  const offer = summary.offer

  if (!offer || !summary.actions.managedAI) return

  return { connectionId: offer.connectionId, version: offer.version, revision: summary.revision }
}

export function useCloudAction(teamId: string) {
  const client = useQueryClient()
  const user = useCurrentUser()
  const unanswered = useRef<{ request: string; key: string }>(undefined)

  // Trying again after a lost answer repeats the same request, so it cannot start twice.
  function keyFor(asked: string) {
    if (unanswered.current?.request !== asked)
      unanswered.current = { request: asked, key: crypto.randomUUID() }

    return unanswered.current.key
  }

  function answered() {
    unanswered.current = undefined
  }

  return useMutation({
    // A decision or a start must never queue until an unrelated future reconnect.
    networkMode: 'always',
    mutationFn: async ({
      action,
      body,
    }: {
      action: CloudAction
      body: Record<string, unknown>
    }) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine)
        throw new Error('Cloud changes require an active connection.')
      const response = await workspaceFetch(
        path(teamId, action),
        'POST',
        body,
        AbortSignal.timeout(15000),
        { 'Idempotency-Key': keyFor(JSON.stringify([teamId, action, body])) },
      )

      if (response.status < 500) answered()

      if (!response.ok) throw await workspaceError(response)

      return response.json() as Promise<{ id: string; revision: number }>
    },
    retry: false,
    onSettled: async () => {
      await client.invalidateQueries({ queryKey: key(teamId, user?.id) })
    },
  })
}

export function cloudActivity(
  teamId: string,
  periodId: string,
  cursor?: string,
  signal?: AbortSignal,
) {
  return request<CloudPage>(
    withQuery(path(teamId, 'activity'), { periodId, cursor }),
    'GET',
    undefined,
    15000,
    signal,
  )
}

export function useCloudActivity(teamId: string, periodId: string | undefined, asOf?: string) {
  const user = useCurrentUser()

  return useInfiniteQuery({
    queryKey: [...key(teamId, user?.id), 'activity', periodId],
    queryFn: periodId
      ? ({ signal, pageParam }) => cloudActivity(teamId, periodId, pageParam, signal)
      : skipToken,
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.next ?? undefined,
    enabled: Boolean(user?.cloudEnabled && periodId && asOf),
    retry: false,
    staleTime: 5000,
    // Refresh pages together so a new call never displaces an older row
    // between independent cursors. Large histories refresh on request.
    refetchInterval: (query) => ((query.state.data?.pages.length ?? 0) > 1 ? false : 30000),
  })
}

export function useCloudInbox(teamId: string) {
  const { data } = useCloud(teamId)

  return (
    data?.routines
      .filter((row) => !row.enabled && row.ref)
      .flatMap((row) => {
        const notice = data.notices?.find((n) => n.ref === row.ref)

        return notice ? [{ ...row, ...notice }] : []
      }) ?? []
  )
}
