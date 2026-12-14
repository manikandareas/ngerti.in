import { useEffect, useState } from 'react'

import type { Item } from './types'

export function useTaskClock(items: Item[], live: boolean) {
  const [now, tick] = useState(Date.now)

  useEffect(() => {
    if (!live) return
    const interval = window.setInterval(() => tick(Date.now()), 30_000)

    return () => window.clearInterval(interval)
  }, [live])
  useEffect(() => {
    const next = Math.min(
      ...items
        .map((row) => Date.parse(row.projectOrganization?.snoozedUntil ?? ''))
        .filter((time) => time > now),
    )

    if (!Number.isFinite(next)) return
    const id = window.setTimeout(
      () => tick(Date.now()),
      Math.min(2147483647, Math.max(0, next - Date.now() + 1)),
    )

    return () => window.clearTimeout(id)
  }, [items, now])

  return now
}
