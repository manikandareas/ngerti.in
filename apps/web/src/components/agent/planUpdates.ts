import { useEffect, useState } from 'react'

import { api } from '../../api'

import type { Plan } from '../../api'

const PLAN_UPDATED_EVENT = 'atlas-plan-updated'

export function emitPlanUpdated(plan: Plan) {
  window.dispatchEvent(new CustomEvent<{ plan: Plan }>(PLAN_UPDATED_EVENT, { detail: { plan } }))
}

type UsePlanOptions = { keepPolling?: boolean }

// Plans are historical records; one authorized read per reference.
export function usePlan(
  planId: string | null | undefined,
  teamId: string | undefined,
  _options?: UsePlanOptions,
  // Optional snapshot the caller already has (e.g. the Plans library row).
  // Used to seed the state instantly on id change so switching plans never
  // shows the previous plan's stale content nor a loading flash — the network
  // poll just refreshes it in the background.
  initial?: Plan | null,
): { plan: Plan | null; loading: boolean } {
  const [plan, setPlan] = useState<Plan | null>(() =>
    planId && initial?.id === planId ? initial : null,
  )
  const [loading, setLoading] = useState(() => Boolean(planId) && initial?.id !== planId)

  // Every re-run of the poll effect below restarts from the caller's snapshot
  // for THIS id (or null), so a previous plan's data never carries across an id
  // switch. Doing it during render keeps that stale frame from being painted.
  const runKey = `${planId ?? ''}|${teamId ?? ''}`
  const [seededRunKey, setSeededRunKey] = useState(runKey)

  if (runKey !== seededRunKey) {
    setSeededRunKey(runKey)
    if (planId) {
      const seed = plan?.id === planId ? plan : initial?.id === planId ? initial : null

      setPlan(seed)
      setLoading(!seed)
    } else {
      setPlan(null)
    }
  }

  useEffect(() => {
    if (!planId) return
    function onPlanUpdated(event: Event) {
      const next = (event as CustomEvent<{ plan?: Plan }>).detail?.plan

      if (!next || next.id !== planId) return
      if (teamId && next.teamId !== teamId) return
      setPlan(next)
    }
    window.addEventListener(PLAN_UPDATED_EVENT, onPlanUpdated)

    return () => window.removeEventListener(PLAN_UPDATED_EVENT, onPlanUpdated)
  }, [planId, teamId])

  useEffect(() => {
    if (!planId) return
    let cancelled = false

    void api
      .agentGetPlan(planId, teamId)
      .then((next) => {
        if (!cancelled) setPlan(next)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [planId, teamId])

  return { plan, loading }
}
