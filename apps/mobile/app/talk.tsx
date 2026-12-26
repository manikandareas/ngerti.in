import { router } from 'expo-router'
import { useEffect } from 'react'

import { servers } from '../src/api/servers'
import { newTask } from '../src/features/talk/new-task'

/** Match the Talk button's tap. Only a deliberate hold may start listening. */
export default function TalkLink() {
  useEffect(() => {
    const active = servers.active()

    router.replace('/')
    if (active && servers.signedIn(active.id)) newTask.write()
  }, [])

  return null
}
