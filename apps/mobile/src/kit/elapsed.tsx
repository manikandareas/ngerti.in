import { elapsed } from '../copy/time'

import { T } from './text'
import { useNow } from './use-now'

/** How long something has been going on. Only this text draws again each second. */
export function Elapsed({ since, className = '' }: { since: number; className?: string }) {
  const now = useNow(1000)

  return (
    <T className={`kit-elapsed font-mono tabular-nums ${className}`} accessibilityLiveRegion="none">
      {elapsed(now - since)}
    </T>
  )
}
