import { focusManager, onlineManager } from '@tanstack/react-query'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

const onFocus = (listener: () => void) => focusManager.subscribe(listener)
const onNetwork = (listener: () => void) => onlineManager.subscribe(listener)

/** The time, read again every `every` ms, for what counts up or down on screen. */
export function useNow(every: number, active = true): number {
  const foreground = useSyncExternalStore(onFocus, () => focusManager.isFocused())
  const paused = useRef(false)
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    if (!active || !foreground) {
      paused.current = true

      return
    }
    const tick = () => setNow(Date.now())
    const first = paused.current ? setTimeout(tick) : undefined
    const timer = setInterval(tick, every)

    paused.current = false

    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [every, active, foreground])

  return now
}

export const useOnline = (): boolean =>
  useSyncExternalStore(onNetwork, () => onlineManager.isOnline())
