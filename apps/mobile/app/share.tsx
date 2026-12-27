import { Redirect, router, useLocalSearchParams } from 'expo-router'
import { getSharedPayloads } from 'expo-sharing'
import { useEffect, useRef, useState } from 'react'

import { useSession } from '../src/api/hooks'
import { servers } from '../src/api/servers'
import { copy } from '../src/copy'
import { discardShare, incoming } from '../src/features/talk/incoming'
import { give } from '../src/features/talk/new-task'
import { Compose } from '../src/features/talk/task-sheet'
import { Page } from '../src/kit/page'
import { snack } from '../src/kit/snack'
import { Empty, LoadingRows } from '../src/kit/state'

import type { Outgoing } from '../src/features/chat/types'

export default function Share() {
  const { at } = useLocalSearchParams<{ at: string }>()

  return (
    <Page title={copy().chat.share}>
      <Incoming key={at} />
    </Page>
  )
}

function Incoming() {
  const [server] = useState(servers.active)
  const session = useSession()
  const [draft, setDraft] = useState<Outgoing | string | null>()
  const sent = useRef(false)
  const words = copy().chat

  useEffect(() => {
    let active = true

    let original: ReturnType<typeof getSharedPayloads> | undefined

    void Promise.resolve()
      .then(() => {
        original = getSharedPayloads()

        return original.length ? incoming(original) : null
      })
      .catch(() => words.pickFailed)
      .then((result) => {
        if (active) setDraft(result)
      })

    return () => {
      active = false
      if (original?.length) discardShare(original)
    }
  }, [words])

  if (!server || session?.server !== server) return <Empty>{words.pickFailed}</Empty>
  if (draft === null) return <Redirect href="/" />
  if (typeof draft === 'string') return <Empty>{draft}</Empty>
  if (!draft) return <LoadingRows />

  return (
    <Compose
      text={draft.text}
      note={`${server.name} · ${server.user.name} · ${server.origin}`}
      share={{
        files: draft.files,
        send: async (bot, rows, text) => {
          if (sent.current || servers.active() !== server || !servers.signedIn(server.id)) return
          sent.current = true
          let chat: string

          try {
            chat = await give(bot, rows, text, draft.files)
          } catch {
            sent.current = false
            snack.show({ text: words.pickFailed })

            return
          }
          if (servers.active() === server) router.replace(`/chat/${chat}`)
        },
      }}
    />
  )
}
