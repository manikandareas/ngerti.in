// Takes the messages in the outbox to the server, for the chat they belong to.
import { focusManager, onlineManager } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useEffect } from 'react'

import { ApiError } from '../../api/client'
import { upload } from '../../api/files'
import { useSession } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { servers } from '../../api/servers'
import { copy } from '../../copy'
import { snack } from '../../kit/snack'
import { afterDelivery } from '../../system/offer'

import { live } from './live'
import { outbox, refused } from './outbox'
import { pathOf, queueKey, readQueue, reload } from './read'

import type { Draft } from './outbox'
import type { Detail, Place } from './read'
import type { Api } from '../../api/client'
import type { Server } from '../../api/servers'

const RETRY_MS = 5_000

/** A quote as Markdown: a Task's message has no place for what it answers. */
const quoted = ({ text, reply }: Draft): string =>
  reply ? `> ${reply.text.replaceAll('\n', '\n> ')}\n\n${text}` : text

const stored = ({ messages, messagesFirstIndex = 0 }: Detail) =>
  messagesFirstIndex + messages.length

async function post({ api, server, id }: Place, draft: Draft, groupId?: string): Promise<void> {
  const team = encodeURIComponent(server.teamId)

  await api.send('POST', `${pathOf(id, '/channel-messages')}?teamId=${team}`, {
    id: draft.id,
    text: draft.text,
    upload: groupId,
    mentions: draft.mentions,
    replyTo: draft.reply?.id,
    workId: draft.workId,
  })
}

async function ask(place: Place, chat: Detail, draft: Draft, groupId?: string): Promise<void> {
  const { server, id } = place
  const text = quoted(draft)
  const files = draft.files.map(({ fileName, size }) => ({ fileName, size, status: 'ready' }))
  const body = (detail: Detail) => ({
    id,
    teamId: server.teamId,
    streamId: draft.streamId,
    baseIndex: stored(detail) || undefined,
    messages: [
      {
        id: draft.id,
        role: 'user',
        parts: [
          ...(text ? [{ type: 'text', text }] : []),
          ...(groupId
            ? [
                {
                  type: 'data-attachment',
                  data: { type: 'transfer-upload', groupId, status: 'ready', files },
                },
              ]
            : []),
        ],
      },
    ],
  })
  const { user } = server
  const own = {
    id: draft.id,
    role: 'user' as const,
    from: 'user' as const,
    sender: user,
    at: draft.at,
    parts: [
      ...(text ? [{ type: 'text' as const, text }] : []),
      ...draft.files.map(({ fileName, size, mediaType }) => ({
        type: 'file' as const,
        fileName,
        size,
        mediaType,
        groupId,
      })),
    ],
  }

  try {
    await live.start(place, body(chat), own)
  } catch (error) {
    if (!(error instanceof ApiError) || error.code !== 'transcript_out_of_sync') throw error
    const now = await reload(place)

    // It was taken, and only the answer was lost.
    if (now.messages.some((message) => message.id === draft.id)) return
    await live.start(place, body(now), own)
  }
}

/** Resolves once the server has the message, and rejects with its `ApiError` if refused. */
export async function deliver(
  { api, server }: { api: Api; server: Server },
  draft: Draft,
  uploaded: (groupId: string) => void,
): Promise<void> {
  const place = { api, server, id: draft.sessionId }
  // A chat may be written to before it was ever read here.
  const chat =
    queryClient.getQueryData<Detail>(keys.conversation(server.id, place.id)) ??
    (await reload(place))
  const groupId =
    draft.groupId ??
    (draft.files.length ? await upload(api, server.teamId, draft.files) : undefined)

  if (groupId && !draft.groupId) uploaded(groupId)
  if (draft.workId && chat.kind !== 'channel')
    throw new ApiError(409, 'work_unavailable', 'Check the selected Task.')
  if (chat.kind === 'channel') {
    await post(place, draft, groupId)
    // Before the draft goes, so that its row never disappears in between.
    await reload(place).catch(() => undefined)
  } else {
    await ask(place, chat, draft, groupId)
    if (!live.get(place))
      await queryClient
        .fetchQuery({
          queryKey: queueKey(server.id, place.id),
          queryFn: () => readQueue(api, server.teamId, place.id),
          staleTime: 0,
        })
        .catch(() => undefined)
  }
  afterDelivery({
    server,
    firstMessage: !chat.watching && chat.messageCount === 0 ? place.id : undefined,
  })
  void queryClient.invalidateQueries({ queryKey: keys.conversations(server.id, server.teamId) })
}

/** Sends every waiting draft of the active server. The root layout calls it once. */
export function useOutboxDelivery(): void {
  const session = useSession()

  useEffect(() => {
    if (!session) return
    let stopped = false
    const current = () =>
      !stopped && servers.active() === session.server && servers.signedIn(session.server.id)
    let timer: ReturnType<typeof setTimeout> | undefined
    const go = () => {
      clearTimeout(timer)
      if (!current() || !outbox.waiting() || !onlineManager.isOnline()) return
      void outbox
        .flush((draft, uploaded) =>
          deliver(session, draft, uploaded).catch((error: unknown) => {
            // The person may be on another page by now.
            if (current() && refused(error))
              snack.show({
                text: copy().chat.notSent,
                see: () => {
                  if (current()) router.navigate(`/chat/${draft.sessionId}`)
                },
              })
            throw error
          }),
        )
        .then(() => {
          clearTimeout(timer)
          if (current() && outbox.waiting()) timer = setTimeout(go, RETRY_MS)
        })
    }
    const stops = [outbox.subscribe(go), onlineManager.subscribe(go), focusManager.subscribe(go)]

    go()

    return () => {
      stopped = true
      clearTimeout(timer)
      for (const stop of stops) stop()
    }
  }, [session])
}
