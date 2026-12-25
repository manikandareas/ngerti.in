import { useState } from 'react'

/** Pull to read again. Its spinner shows for a pull only, not for what the app reads by itself. */
export function usePull(refresh: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false)

  return {
    refreshing,
    onRefresh: () => {
      setRefreshing(true)
      void refresh().finally(() => setRefreshing(false))
    },
  }
}
