import { Stack, useLocalSearchParams } from 'expo-router'

import { RemoteScreen } from '../src/features/remote/screen'

/** `session`: the desktop of a Bot or a Task. `runtime`: a Computer's own. */
export default function RemoteRoute() {
  const { session, runtime } = useLocalSearchParams<{ session?: string; runtime?: string }>()

  return (
    <>
      {/* The pad takes every pull, so only the edge goes back. */}
      <Stack.Screen options={{ orientation: 'all', fullScreenGestureEnabled: false }} />
      <RemoteScreen
        key={runtime ?? session}
        owner={runtime ? { runtimeId: runtime } : { sessionId: session ?? '' }}
      />
    </>
  )
}
