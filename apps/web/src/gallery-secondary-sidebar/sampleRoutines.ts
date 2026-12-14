import type { AgentTrigger } from '../api'

import { USER, iso, GROUP, BOT } from './sampleTeam.ts'

export const triggers = new Map<string, AgentTrigger[]>()
const goals = new Map<
  string,
  {
    id: string
    title: string
    objective: string
    progress: string
    state: string
    workState: string
    nextRunAt: string
    revision: number
    coordinatorId?: string
  }[]
>()

export function routines(id: string) {
  if (!triggers.has(id))
    triggers.set(id, [
      {
        id: `${id}-routine-1`,
        userId: USER.id,
        targetSessionId: id,
        name: 'Morning status check',
        triggerType: 'heartbeat',
        heartbeatIntervalSeconds: 3600,
        messageTemplate: 'Check release progress.',
        enabled: true,
        canManage: true,
        nextRunAt: iso(-30),
        createdAt: iso(200),
        updatedAt: iso(),
        ...(id === GROUP ? { groupRoutineExecutor: BOT } : {}),
      },
      {
        id: `${id}-routine-2`,
        userId: USER.id,
        targetSessionId: id,
        name: 'Review until complete',
        triggerType: 'loop',
        loopSchedule: { intervalSeconds: 300, maxRuns: 12 },
        loopProgress: { runs: 4 },
        messageTemplate: 'Verify open items.',
        enabled: false,
        canManage: true,
        createdAt: iso(200),
        updatedAt: iso(),
        ...(id === GROUP ? { groupRoutineExecutor: 'auto' } : {}),
      },
    ])

  return triggers.get(id)!
}
export function sessionGoals(id: string) {
  if (!goals.has(id))
    goals.set(id, [
      {
        id: `${id}-goal-1`,
        title: 'Ship a polished release',
        objective: 'Resolve all open review items.',
        progress: '3 of 5 checks complete. Mobile review is pending.',
        state: 'active',
        workState: 'ready',
        nextRunAt: iso(-30),
        revision: 1,
        ...(id === GROUP ? { coordinatorId: BOT } : {}),
      },
      {
        id: `${id}-goal-2`,
        title: 'Publish release notes',
        objective: 'Prepare notes for the team.',
        progress: 'Draft approved.',
        state: 'completed',
        workState: 'ready',
        nextRunAt: iso(),
        revision: 2,
      },
    ])

  return goals.get(id)!
}
