import Storage from 'expo-sqlite/kv-store'
import { useEffect, useState } from 'react'
import { ActivityIndicator, AppState, View } from 'react-native'

import { previewHandlers } from '../../api/events'
import { useSession } from '../../api/hooks'
import { useServer } from '../../api/use-server'
import { Face } from '../../kit/face'
import { T } from '../../kit/text'

import { pathOf } from './read'

import type { Member } from './types'

export function Typing({ id, bot, pending }: { id: string; bot: Member; pending: boolean }) {
  const server = useServer()?.server
  const [draft, setDraft] = useState('')

  useEffect(() => {
    let current: string | undefined
    let timeout: ReturnType<typeof setTimeout>
    const clear = () => {
      clearTimeout(timeout)
      current = undefined
      setDraft('')
    }
    const listener: Parameters<typeof previewHandlers.add>[0] = (s, team, channel, reply) => {
      if (
        s !== server?.id ||
        team !== server.teamId ||
        channel !== id ||
        reply.botId !== bot.id ||
        AppState.currentState !== 'active'
      )
        return
      if (!reply.text && reply.id !== current) return
      if (!reply.text && !reply.posted) return clear()
      clearTimeout(timeout)
      if (reply.text) {
        current = reply.id
        setDraft(reply.text)
      }
      timeout = setTimeout(clear, reply.posted ? 800 : 5000)
    }

    previewHandlers.add(listener)
    const sub = AppState.addEventListener('change', clear)

    return () => {
      clearTimeout(timeout)
      sub.remove()
      previewHandlers.delete(listener)
    }
  }, [server, id, bot.id])
  if (!pending && !draft) return null

  return (
    <View className="mx-5 mt-3 flex-row items-end gap-2" accessibilityLiveRegion="polite">
      <Face of={bot.face} size={30} state="working" />
      <View className="max-w-[84%] rounded-2xl bg-surface-sunken px-4 py-2">
        {draft ? <T>{draft}</T> : <ActivityIndicator size="small" />}
      </View>
    </View>
  )
}

export function useDM(id: string, dm?: boolean, owner?: boolean, needsSetup?: boolean) {
  const session = useSession()
  const [sendingUntil, signalSending] = useState(0)

  useEffect(() => {
    if (!dm || !session) return
    const { server, api } = session

    Storage.setItemSync(`lastDM.${server.id}.${server.teamId}`, id)
    if (owner && !needsSetup)
      void api
        .send(
          'POST',
          `${pathOf(id, '/channel-prepare')}?teamId=${encodeURIComponent(server.teamId)}`,
        )
        .catch(() => undefined)
  }, [dm, session, id, owner, needsSetup])
  useEffect(() => {
    if (!sendingUntil) return
    const timer = setTimeout(() => signalSending(0), Math.max(0, sendingUntil - Date.now()))

    return () => clearTimeout(timer)
  }, [sendingUntil])

  return { sendingUntil, signalSending }
}
