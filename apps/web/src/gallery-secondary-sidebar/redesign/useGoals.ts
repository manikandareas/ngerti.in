import { useQuery } from '@tanstack/react-query'
import { api } from '../../api'
import { request, withQuery } from '../../workspace-request'
import { TEAM } from '../fixtures'

/* ---------- Goals ---------- */

export type Goal = {
  id: string
  title: string
  objective: string
  progress: string
  state: 'active' | 'paused' | 'stopped' | 'completed'
  workState: string
  nextRunAt: string | null
  revision: number
  /** A Group Chat's Goal: the Bot that keeps it moving. */
  coordinatorId?: string
}

export const goalsPath = (sessionId: string) =>
  `/agent/conversations/${encodeURIComponent(sessionId)}/goals`

/** A chat's Goals, under the production section's query key so both stay in step. */
export function useGoals(sessionId: string) {
  return useQuery({
    queryKey: ['workspace-goals', TEAM, sessionId],
    queryFn: () => request<{ goals: Goal[] }>(withQuery(goalsPath(sessionId), { teamId: TEAM })),
  })
}

export function useRoutines(sessionId: string) {
  return useQuery({
    queryKey: ['ssr-triggers', TEAM, sessionId],
    queryFn: () => api.agentListTriggers(TEAM, sessionId),
  })
}
