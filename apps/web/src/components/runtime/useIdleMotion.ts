import { useSyncExternalStore } from 'react'

import { prefersReducedMotion } from '../../lib/motion'

function subscribeMotion(notify: () => void) {
  const preference = window.matchMedia('(prefers-reduced-motion: reduce)')

  preference.addEventListener('change', notify)

  return () => preference.removeEventListener('change', notify)
}

export function useIdleMotion() {
  return !useSyncExternalStore(subscribeMotion, prefersReducedMotion, () => true)
}
