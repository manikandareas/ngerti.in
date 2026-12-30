import { useMemo, useState } from 'react'

import { useCloud } from '../../api/cloud'
import { useMinuteClock } from '../../hooks/useMinuteClock'
import { localRuntimeDevice } from '../agent/panel/agentSignInModel'
import { meter } from '../cloud/format'

import { IDLE_MS, isValidSchedule, nextRuns, periodUse } from './impact'

import type { RoutineSchedule } from './impact'
import type { CloudSummary } from '../../api/cloud'

/** A Routine pinned to another known device never uses the Cloud computer. */
function elsewhere(summary: CloudSummary | undefined, runtimeId?: string) {
  const cloud = summary?.computer?.runtimeId ?? summary?.offer?.runtimeId

  if (!cloud || !runtimeId) return false

  return runtimeId !== cloud && runtimeId !== localRuntimeDevice(cloud)
}

function timing(schedule: RoutineSchedule, now: number, end: number, runMs: number) {
  if (!isValidSchedule(schedule)) return
  if (schedule.kind === 'webhook')
    return { runs: [], seconds: Math.round((runMs + IDLE_MS) / 1000) }
  const runs = nextRuns(schedule, now, runMs)

  if (end <= now) return { runs, seconds: 0 }
  const use = periodUse(schedule, now, end, runMs)

  return { runs, seconds: use.seconds, count: use.runs }
}

function project(
  schedule: RoutineSchedule,
  summary: CloudSummary | undefined,
  now: number,
  runMs: number,
) {
  const parsedEnd = summary?.period ? Date.parse(summary.period.end) : NaN
  const end = Number.isFinite(parsedEnd) ? parsedEnd : 0
  const plan = timing(schedule, now, end, runMs)
  const computer = summary && meter(summary, 'computer_seconds')
  const available = summary && (computer?.available ?? 0)
  const unlimited = Boolean(computer?.unlimited)
  const short =
    plan && available !== undefined && (end <= now || (!unlimited && plan.seconds > available))

  return {
    schedule,
    plan,
    available,
    unlimited,
    short,
    payer: summary?.payer ? summary.teamName : undefined,
    end: end > now ? end : undefined,
  }
}

export function useRoutineImpact(
  teamId: string | undefined,
  schedule: RoutineSchedule | undefined,
  runtimeId?: string,
) {
  const { data: summary, enabled, isError } = useCloud(teamId)
  const now = useMinuteClock().getTime()
  const [minutes, setMinutes] = useState(5)
  const shown =
    enabled && (summary ? Boolean(summary.computer) : isError) && !elsewhere(summary, runtimeId)
  const key = JSON.stringify(schedule)
  const impact = useMemo(
    () =>
      shown && key
        ? project(JSON.parse(key) as RoutineSchedule, summary, now, minutes * 60_000)
        : undefined,
    [shown, key, summary, now, minutes],
  )

  return impact && { ...impact, minutes, setMinutes, now }
}

export type RoutineImpactModel = NonNullable<ReturnType<typeof useRoutineImpact>>
