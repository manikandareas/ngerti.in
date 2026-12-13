import { createHash } from 'node:crypto'

import type { LoopPacing, LoopProgress, LoopSchedule } from './routine-loop-config'

export function advanceRoutineLoop(input: {
  schedule: LoopSchedule
  previous?: LoopPacing
  progress?: LoopProgress
  dispatched: boolean
  condition?: NonNullable<LoopProgress['condition']>
  result?: { reading: number } | { answer: string }
  settledAt: Date
}) {
  const { schedule, progress, condition, result, settledAt } = input
  const count = Number(input.dispatched)
  const runs = (progress?.runs ?? 0) + count
  const budgetUsed = Math.min(100, (progress?.budgetUsed ?? 0) + count)
  let pacing = schedule.selfPaced ? input.previous : undefined

  if (schedule.selfPaced && result) {
    const digest = createHash('sha256').update(JSON.stringify(result)).digest('hex')
    const ceiling = schedule.selfPaced.maxIntervalSeconds ?? Math.max(schedule.intervalSeconds, 900)

    pacing = {
      digest,
      delaySeconds:
        pacing?.digest === digest
          ? Math.min(ceiling, pacing.delaySeconds * 2)
          : schedule.intervalSeconds,
    }
  }
  const reason: LoopProgress['reason'] =
    condition === 'matched'
      ? 'condition_met'
      : schedule.maxRuns !== undefined && runs >= schedule.maxRuns
        ? 'run_limit'
        : budgetUsed === 100
          ? 'safety_limit'
          : undefined

  return {
    progress: {
      runs,
      budgetUsed,
      ...(condition ? { condition } : {}),
      ...(reason ? { reason } : {}),
    },
    pacing,
    nextAt: new Date(
      settledAt.getTime() + (pacing?.delaySeconds ?? schedule.intervalSeconds) * 1000,
    ),
  }
}
