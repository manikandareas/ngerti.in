import { useEffect } from 'react'

// A direct gallery link holds the loading state. Only an interactive setup advances automatically.
export function AutoCheck({ onReady }: { onReady: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onReady, 1500)

    return () => window.clearTimeout(timer)
  }, [onReady])

  return null
}
