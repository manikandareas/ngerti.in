import { useState } from 'react'

import { ApiError } from '../../api/client'
import { useDevices, useSession } from '../../api/hooks'
import { copy } from '../../copy'
import { haptics } from '../../kit/haptics'
import { snack } from '../../kit/snack'

const LIMIT_MS = 90_000
const POLL_MS = 3_000

/** Turns the lights on in a Box, and says so honestly when they stay off. `wake` tells if it runs. */
export function useWake() {
  const session = useSession()
  const devices = useDevices()
  const [waking, setWaking] = useState<ReadonlySet<string>>(new Set())

  async function wake({ id, name }: { id: string; name: string }): Promise<boolean> {
    if (!session || waking.has(id)) return false
    const { api, server } = session
    const path = `/agent/devices/${encodeURIComponent(id)}/box/resume`
    const until = Date.now() + LIMIT_MS

    setWaking((now) => new Set(now).add(id))
    try {
      await api
        .send('POST', `${path}?teamId=${encodeURIComponent(server.teamId)}`)
        .catch((error: unknown) => {
          // A slow start can outlast the request; only a refusal ends it here.
          if (error instanceof ApiError) throw error
        })
      while (Date.now() < until) {
        const { data } = await devices.refetch()

        if (data?.find(({ deviceId }) => deviceId === id)?.box?.state === 'running') {
          haptics.success()

          return true
        }
        await new Promise((done) => setTimeout(done, POLL_MS))
      }
      throw new Error('The computer did not start in time')
    } catch {
      haptics.warning()
      snack.show({ text: copy().office.wakeFailed(name) })

      return false
    } finally {
      setWaking((now) => new Set([...now].filter((other) => other !== id)))
    }
  }

  return { waking, wake }
}
