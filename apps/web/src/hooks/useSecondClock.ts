import { useSyncExternalStore } from 'react'

// Shared 1-second clock that runs only while at least one subscriber is active,
// avoiding root-level 1Hz re-renders across the full chat transcript.
let secondNow = Date.now()
let secondTimer: number | null = null
const listeners = new Set<() => void>()

function subscribeSecondClock(listener: () => void) {
  listeners.add(listener)
  if (secondTimer === null && typeof window !== 'undefined') {
    secondNow = Date.now()
    secondTimer = window.setInterval(() => {
      secondNow = Date.now()
      for (const cb of listeners) cb()
    }, 1000)
  }

  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && secondTimer !== null) {
      window.clearInterval(secondTimer)
      secondTimer = null
    }
  }
}

function noopSubscribe() {
  return () => undefined
}

export function useSecondClock(active: boolean, fallback = 0): number {
  return useSyncExternalStore(
    active ? subscribeSecondClock : noopSubscribe,
    () => (active ? secondNow : fallback),
    () => fallback,
  )
}
