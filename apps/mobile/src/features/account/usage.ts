// Pemakaian: how much of each plan is used, and the last seven days.
import { useMemo } from 'react'

import { ApiError } from '../../api/client'
import { useTeamQuery } from '../../api/hooks'
import { useNow } from '../../kit/use-now'

import { keyOf, statusOf, teamPath } from './query'

import type { Runtime } from './computers'
import type { CloudMeter, CloudSummary } from '../../../../web/src/api/cloud'

type Quota = {
  runtimeId: string
  provider: string
  available: boolean
  offline?: true
  accountKey?: string
  windows: { id: string; label: string; usedPercent: number; resetsAt: string | null }[]
}
type Cloud = { meters: CloudMeter[]; period: CloudSummary['period'] }
type Day = { date: string; members: { costUsd: number; totalTokens: number }[] }

export type Meter = {
  id: string
  /** `cloud` is the team's hosted credit. */
  provider: string
  /** The agent's name; none for `cloud`. */
  name?: string
  /** The provider's own name for the window, such as `5-hour`. */
  window?: string
  unit?: CloudMeter['unit']
  /** 0 to 1 of the limit that is used. Missing when there is no limit to measure against. */
  share?: number
  resetsAt?: string
  offline?: true
}
export type DayUse = { date: string; tokens: number; costUsd: number }

export function meters(
  quotas: readonly Quota[],
  runtimes: readonly Pick<Runtime, 'id' | 'label'>[],
  cloud: Cloud | null,
): Meter[] {
  const names = new Map(runtimes.map(({ id, label }) => [id, label]))
  const accounts = new Set<string>()
  const own = quotas.flatMap((quota): Meter[] => {
    const { runtimeId, provider, accountKey, offline, windows } = quota

    // Agents on one account run out together.
    if (accountKey && accounts.has(accountKey)) return []
    if (accountKey) accounts.add(accountKey)
    const base = { provider, name: names.get(runtimeId), ...(offline ? { offline } : {}) }

    if (!quota.available || !windows.length) return [{ ...base, id: runtimeId }]

    return windows.map((window) => ({
      ...base,
      id: `${runtimeId}/${window.id}`,
      window: window.label,
      share: Math.min(1, window.usedPercent / 100),
      ...(window.resetsAt ? { resetsAt: window.resetsAt } : {}),
    }))
  })
  const hosted = (cloud?.meters ?? []).map(({ unit, included, spent }) => ({
    id: `cloud/${unit}`,
    provider: 'cloud',
    unit,
    ...(included > 0 ? { share: Math.min(1, spent / included) } : {}),
    ...(cloud?.period ? { resetsAt: cloud.period.end } : {}),
  }))

  return [...own, ...hosted]
}

/** The last seven UTC days, today last; a day without use counts zero. */
export function week(days: readonly Day[], now: number): DayUse[] {
  const byDate = new Map(days.map((day) => [day.date, day.members]))

  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now - (6 - i) * 86_400_000).toISOString().slice(0, 10)
    const members = byDate.get(date) ?? []

    return {
      date,
      tokens: members.reduce((sum, member) => sum + member.totalTokens, 0),
      costUsd: members.reduce((sum, member) => sum + member.costUsd, 0),
    }
  })
}

export function useUsage() {
  const quotas = useTeamQuery({
    key: keyOf('quota'),
    read: async (api, teamId) =>
      (await api.get<{ quotas: Quota[] }>(`${teamPath(teamId)}/agent-runtimes/quota`)).quotas,
  })
  // Same key and shape as `useComputers`.
  const runtimes = useTeamQuery({
    key: keyOf('runtimes'),
    read: async (api, teamId) =>
      (await api.get<{ runtimes: Runtime[] }>(`${teamPath(teamId)}/agent-runtimes`)).runtimes,
  })
  const cloud = useTeamQuery({
    key: keyOf('cloud'),
    read: (api, teamId) =>
      api.get<Cloud>(`${teamPath(teamId)}/cloud/summary`).catch((error: unknown) => {
        // A self-hosted server has no hosted credit.
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      }),
  })
  const days = useTeamQuery({
    key: keyOf('usage'),
    read: async (api, teamId) => (await api.get<{ days: Day[] }>(`${teamPath(teamId)}/usage`)).days,
  })
  const now = useNow(60_000)
  const rows = useMemo(
    () => meters(quotas.data ?? [], runtimes.data ?? [], cloud.data ?? null),
    [quotas.data, runtimes.data, cloud.data],
  )

  return {
    status: statusOf(quotas, runtimes, cloud, days),
    meters: rows,
    week: week(days.data ?? [], now),
    refetch: (): Promise<unknown> =>
      Promise.all([quotas.refetch(), runtimes.refetch(), cloud.refetch(), days.refetch()]),
  }
}
