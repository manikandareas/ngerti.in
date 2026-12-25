import { router, useLocalSearchParams } from 'expo-router'

import { servers } from '../src/api/servers'
import { Connect } from '../src/features/connect/connect'

export default function ConnectRoute() {
  const { link, origin } = useLocalSearchParams<{ link?: string; origin?: string }>()

  return (
    <Connect
      key={link}
      link={link}
      origin={origin}
      onClose={servers.active() ? () => router.dismissTo('/') : undefined}
      onDone={() => router.dismissTo('/')}
    />
  )
}
