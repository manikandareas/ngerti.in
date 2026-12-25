import { onlineManager } from '@tanstack/react-query'
import { useEffect, useState, useSyncExternalStore } from 'react'

/** The time, read again every `every` ms, for what counts up or down on screen. */
export function useNow(every: number, active = true): number {
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    if (!active) return
    const tick = () => setNow(Date.now())
    const first = setTimeout(tick)
    const timer = setInterval(tick, every)

    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [every, active])

  return now
}

export const useOnline = (): boolean =>
  useSyncExternalStore(
    (listener) => onlineManager.subscribe(listener),
    () => onlineManager.isOnline(),
  )
