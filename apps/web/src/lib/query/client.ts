import { focusManager, QueryClient } from '@tanstack/react-query'

import { WARM_THREAD_TTL_MS, installThreadCacheBudget } from './threadCache.ts'

import { isAccountGone, isSessionRejected, parseAtlasError } from '../../api/errors.ts'
import { isPageVisible, subscribePageVisibility } from '../pixel-avatar/page-visibility.ts'

const TIMEOUT = /timeout|timed out/i

/** Only a read that never got an answer is worth one more try. The main process already retries
 *  quick connection failures, a timeout would wait on the same dead connection, and a refusal the
 *  backend wrote (it carries a code) answers the same way again. */
export function retryRead(failures: number, error: unknown): boolean {
  if (failures >= 1) return false
  if (isSessionRejected(error) || isAccountGone(error)) return false
  const parsed = parseAtlasError(error)

  return parsed.code === undefined && !TIMEOUT.test(parsed.message)
}

export function createQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      // A hidden window does not poll; focus and visibility refresh what went stale meanwhile.
      queries: {
        retry: retryRead,
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        refetchIntervalInBackground: false,
      },
      // A write is never sent twice on its own.
      mutations: { retry: false },
    },
  })

  // Shared settled Task snapshots and Bot windows age out without needing a navigation.
  client.setQueryDefaults(['team'], { gcTime: WARM_THREAD_TTL_MS })
  installThreadCacheBudget(client)

  return client
}

export const queryClient = createQueryClient()

// A visible window counts as focused, so a blurred one keeps polling. Focusing it also refreshes
// what went stale, which visibility alone misses: Electron's window stays visible behind another app.
focusManager.setEventListener((handleFocus) => {
  if (typeof window === 'undefined' || typeof document === 'undefined') return
  const onVisibility = () => handleFocus(isPageVisible())
  const onFocus = () => {
    handleFocus(false)
    onVisibility()
  }

  window.addEventListener('focus', onFocus)
  const unsubscribe = subscribePageVisibility(onVisibility)

  onVisibility()

  return () => {
    window.removeEventListener('focus', onFocus)
    unsubscribe()
  }
})
