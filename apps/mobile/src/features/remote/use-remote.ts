import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'

import { useSession } from '../../api/hooks'

import { connectRemote } from './socket'

import type { RemoteOwner, RemoteState } from './socket'

export type Remote = ReturnType<typeof connectRemote>

/** One connection to a Computer's screen for as long as the page is open. */
export function useRemote(owner: RemoteOwner) {
  const server = useSession()?.server
  const key = JSON.stringify(owner)
  const remote = useRef<Remote>(null)
  const [round, setRound] = useState(0)
  const [state, setState] = useState<RemoteState>({ state: 'opening' })
  const away = state.state === 'closed' && state.reason === 'left'

  useEffect(() => {
    if (!server) return
    const connection = connectRemote(server, JSON.parse(key) as RemoteOwner, setState)

    remote.current = connection

    return () => {
      remote.current = null
      connection.close()
    }
  }, [server, key, round])
  // Leaving the app gave the screen back. Coming back only watches again.
  useEffect(() => {
    if (!away) return
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') setRound((now) => now + 1)
    })

    return () => subscription.remove()
  }, [away])

  return { remote, state, round, again: () => setRound((now) => now + 1) }
}
