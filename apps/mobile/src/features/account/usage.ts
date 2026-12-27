// Pemakaian: how much of each plan is used, and the last seven days.
import { useIsFocused } from 'expo-router'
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
  reason?: string
  offline?: true
  accountKey?: string
  windows: { id: string; label: string; usedPercent: number; resetsAt: string | null }[]
}
type Cloud = { meters: CloudMeter[]; period: CloudSummary['period'] }
type Row = { keys: { time?: string | null }; totalTokens: number }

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
  unavailable?: 'signedOut' | 'unsupported' | 'unknown'
}
/** `at` is the day's midnight on this phone. */
export type DayUse = { at: number; tokens: number }

export function meters(
  quotas: readonly Quota[],
  runtimes: readonly Pick<Runtime, 'id' | 'label'>[],
  cloud: Cloud | null,
): Meter[] {
  const names = new Map(runtimes.map(({ id, label }) => [id, label]))
  const read = ({ available, windows }: Quota) => available && windows.length > 0
  const accounts = new Map<string, Quota>()

  // Agents on one account run out together. One that could be read speaks for the others.
  for (const quota of quotas) {
    const known = quota.accountKey && accounts.get(quota.accountKey)

    if (quota.accountKey && (!known || (!read(known) && read(quota))))
      accounts.set(quota.accountKey, quota)
  }
  const own = quotas.flatMap((quota): Meter[] => {
    const { runtimeId, provider, accountKey, offline, windows } = quota

    if (accountKey && accounts.get(accountKey) !== quota) return []
    const base = { provider, name: names.get(runtimeId), ...(offline ? { offline } : {}) }

    if (!read(quota)) {
      const unavailable = quota.reason?.startsWith('Sign in to ')
        ? 'signedOut'
        : quota.reason?.endsWith('does not report usage')
          ? 'unsupported'
          : 'unknown'

      return [{ ...base, id: runtimeId, unavailable }]
    }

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

/** Midnight on this phone, so many days before `now`. A day is not always 24 hours. */
function midnight(now: number, before: number): number {
  const day = new Date(now)

  return new Date(day.getFullYear(), day.getMonth(), day.getDate() - before).getTime()
}

/** The last seven days, today last; a day without use counts zero. */
export function week(rows: readonly Row[], now: number): DayUse[] {
  const used = new Map(
    rows.map(({ keys, totalTokens }) => [midnight(Date.parse(keys.time ?? ''), 0), totalTokens]),
  )

  return Array.from({ length: 7 }, (_, i) => {
    const at = midnight(now, 6 - i)

    return { at, tokens: used.get(at) ?? 0 }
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
    key: keyOf('week'),
    read: async (api, teamId) =>
      (
        await api.get<{ rows: Row[] }>(`${teamPath(teamId)}/usage/query`, {
          bucket: 'day',
          timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
          from: new Date(midnight(Date.now(), 6)).toISOString(),
          to: new Date(midnight(Date.now(), -1)).toISOString(),
        })
      ).rows,
  })
  const now = useNow(60_000, useIsFocused())
  const rows = useMemo(
    () => meters(quotas.data ?? [], runtimes.data ?? [], cloud.data ?? null),
    [quotas.data, runtimes.data, cloud.data],
  )

  return {
    status: statusOf(quotas, runtimes, cloud, days),
    hasCloud: Boolean(cloud.data),
    meters: rows,
    week: week(days.data ?? [], now),
    refetch: (): Promise<unknown> =>
      Promise.all([quotas.refetch(), runtimes.refetch(), cloud.refetch(), days.refetch()]),
  }
}
