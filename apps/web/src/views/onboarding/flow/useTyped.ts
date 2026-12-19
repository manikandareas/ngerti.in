import { useEffect, useState } from 'react'

import { isPageVisible, subscribePageVisibility } from '../../../lib/pixel-avatar/page-visibility'

/** Only schedule the next character. A late frame catches up without replaying missed ticks. */
export function useTyped(total: number, delay: number, tick: number, skip: boolean): number {
  const [count, setCount] = useState(0)

  useEffect(() => {
    if (skip || !total) return
    const start = performance.now() + delay
    let timer: number

    function resume() {
      window.clearTimeout(timer)
      if (isPageVisible())
        timer = window.setTimeout(advance, Math.max(0, start + tick - performance.now()))
    }

    function advance() {
      const elapsed = performance.now() - start
      const next = Math.max(0, Math.floor(elapsed / tick))

      setCount(Math.min(total, next))
      if (next < total) timer = window.setTimeout(advance, Math.ceil((next + 1) * tick - elapsed))
      else unsubscribe()
    }

    const unsubscribe = subscribePageVisibility(resume)

    resume()

    return () => {
      window.clearTimeout(timer)
      unsubscribe()
    }
  }, [total, delay, tick, skip])

  return skip ? total : Math.min(count, total)
}
