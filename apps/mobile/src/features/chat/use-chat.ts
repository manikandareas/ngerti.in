// One chat, whatever it is: with a Bot, with several, or a Task. The screen does not care which.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'

import { ApiError } from '../../api/client'
import { useConversations, useDevices, useSession, useTeamQuery } from '../../api/hooks'
import { keys, queryClient } from '../../api/queries'
import { useServer } from '../../api/use-server'
import { copy } from '../../copy'
import { useOnline, useNow } from '../../kit/use-now'
import { groupOf, stateOf } from '../code/groups'
import { deviceOf } from '../office/rooms'

import { botOf, botOfChat, byId, faceFrom, faceOf, isBot, isRunning, needsSetup } from './bots'
import { useHistory } from './history'
import { live, useLive } from './live'
import { outbox } from './outbox'
import { draftPost, firstUnread, postsOf, sameObjects, withTurn } from './posts'
import { agentsKey, pathOf, queueKey, readAgents, readChat, readQueue } from './read'
import { channelRuns, taskRun } from './run'
import { fromStored } from './stored'
import { useActions } from './use-actions'

import type { People } from './posts'
import type { Queued } from './read'
import type { Message } from './stored'
import type { Chat, Member, Post, Run } from './types'
import type { AgentPersistedMessage } from '../../../../web/src/api/agent-types'

export { useOutboxDelivery } from './delivery'

const RUNNING_MS = 5_000
const NO_QUEUE: Queued[] = []
const NOBODY = { id: '', name: '' }

// One object for each stored message, so a message that did not change is not drawn again.
const read = new WeakMap<AgentPersistedMessage, Message>()

function parsed(message: AgentPersistedMessage): Message {
  const known = read.get(message) ?? fromStored(message)

  read.set(message, known)

  return known
}

export function useChat(id: string, focused: boolean, details: boolean) {
  const active = useServer()
  const session = useSession()
  const online = useOnline()
  const place = useMemo(() => active && { ...active, id }, [active, id])
  const rows = useConversations({ enabled: focused }).data
  const known = useMemo(() => byId(rows ?? []), [rows])
  const listed = known.get(id)
  const detail = useTeamQuery({
    key: (server) => keys.conversation(server, id),
    enabled: focused,
    read: (api, teamId) => readChat(api, teamId, id),
  })
  // The list hears of a reply first; the detail has what the list leaves out.
  const row = useMemo(
    () => (detail.data ? { ...detail.data, ...listed } : listed),
    [detail.data, listed],
  )
  const now = useNow(30_000, focused && !!row?.workspace?.projectId)
  const channel = row?.kind === 'channel'
  // Only a Task shows its computer outside the details sheet.
  const devices = useDevices(details || (!!row && !channel && !isBot(row))).data
  const running = row !== undefined && isRunning(row)
  const agents = useTeamQuery({
    key: (server) => agentsKey(server, id),
    read: (api, teamId) => readAgents(api, teamId, id),
    enabled: focused && channel,
  }).data
  const queued = useTeamQuery({
    key: (server) => queueKey(server, id),
    read: (api, teamId) => readQueue(api, teamId, id),
    enabled: focused && row !== undefined && !channel,
    every: () => running && RUNNING_MS,
  }).data
  const { messages: stored, older } = useHistory(id, detail.data)
  const turn = useLive(place ?? undefined, focused)
  const version = useSyncExternalStore(outbox.subscribe, outbox.version)
  const viewer = active?.server.user ?? NOBODY

  // A Task's reply is followed while its chat is open, and goes on after the background.
  // The list may no longer know of a reply that was left in the middle.
  const left = turn?.ended === false ? turn.streamId : undefined
  const streamId = channel ? undefined : (row?.activeRun?.streamId ?? left)

  useEffect(() => (place ? live.watch(place) : undefined), [place])
  useEffect(() => {
    if (!place || !session || !streamId) return
    if (!online) {
      live.pause(place)
      live.forgive()

      return
    }
    if (AppState.currentState === 'active') live.follow(place, streamId)
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') {
        live.forgive()
        live.follow(place, streamId)
      } else if (status === 'background') live.pause(place)
    })

    return () => subscription.remove()
    // `detail` changes with each read, which is when a lost reply is worth asking for again.
  }, [place, session, streamId, online, detail.dataUpdatedAt])

  const chat = useMemo<Chat | undefined>(() => {
    if (!row) return undefined
    const bot = channel
      ? known.get(botOfChat(row) ?? '')
      : (known.get(row.projectBot?.sessionId ?? '') ?? botOf(row, known))
    const alone = channel ? botOfChat(row) : undefined
    const members: Member[] = channel
      ? (agents ?? []).map(({ sessionId, title, avatar, avatarBackground, ownerId }) => ({
          id: sessionId,
          name: title,
          face: faceFrom(sessionId, avatar, avatarBackground),
          lead: row.leadAgentSessionId === sessionId,
          mine: ownerId === viewer.id,
        }))
      : bot
        ? [{ id: bot.sessionId, name: bot.title, face: faceOf(bot), lead: false, mine: true }]
        : []
    const at = row.workspace?.computer?.deviceId ?? deviceOf((bot ?? row).runtimeId)
    const device = devices?.find(({ deviceId }) => deviceId === at)
    const group = row.workspace?.projectId ? groupOf(row, now) : undefined
    const names = members.map(({ name }) => name).join(', ')

    return {
      id,
      kind: channel ? (alone ? 'bot' : 'group') : isBot(row) ? 'bot' : 'task',
      title: (channel ? bot?.title : undefined) || row.title || names,
      botId: bot?.sessionId ?? alone,
      needsSetup: Boolean(alone && bot && needsSetup(bot)),
      members,
      device: device && {
        name: device.label,
        online: device.box ? device.box.state === 'running' : device.online === true,
      },
      canWrite: !row.readOnly && !row.archivedAt,
      archived: Boolean(row.archivedAt),
      code: !channel && Boolean(row.workspace?.projectId),
      progress:
        group &&
        (group === 'done' || group === 'snoozed'
          ? copy().code[group]
          : copy().code.states[stateOf(row)]),
    }
  }, [row, channel, known, agents, devices, viewer, id, now])

  const people = useMemo<People>(() => {
    const bots = new Map(
      [...known.values()]
        .filter(isBot)
        .map((bot) => [bot.sessionId, { id: bot.sessionId, name: bot.title, face: faceOf(bot) }]),
    )

    for (const { id: key, name, face } of chat?.members ?? [])
      bots.set(key, { id: key, name, face })
    const [bot] = chat?.members ?? []

    return {
      viewer,
      owner: row?.isOwner !== false,
      agent: channel
        ? undefined
        : {
            id: bot?.id ?? id,
            name: bot?.name ?? chat?.title ?? '',
            face: bot?.face ?? { avatar: id },
          },
      bots,
    }
  }, [known, chat, viewer, row?.isOwner, channel, id])

  const drafts = useMemo(
    () => (version >= 0 && place ? outbox.list(place.id) : []),
    [version, place],
  )
  const [posts, setPosts] = useState<Post[]>([])
  const next = useMemo(() => {
    const said = postsOf(
      withTurn(stored.map(parsed), turn),
      people,
      detail.data?.timelineEvents,
      !older.more,
    )
    const there = new Set(said.map((post) => post.id))

    return [
      ...said,
      ...drafts.filter((draft) => !there.has(draft.id)).map((draft) => draftPost(draft, viewer)),
    ]
  }, [stored, turn, people, detail.data?.timelineEvents, older.more, drafts, viewer])
  const kept = useMemo(() => sameObjects(posts, next), [posts, next])

  // The objects of the last render are what the next one is compared with.
  if (kept !== posts) setPosts(kept)

  const runs = useMemo<Run[]>(() => {
    if (!row) return []
    if (channel) return channelRuns({ id, bot: chat?.botId, agents: chat?.members ?? [] }, known)
    const run = taskRun(row, people.agent!, turn)

    return run ? [run] : []
  }, [row, channel, chat, known, people, turn, id])

  // Where reading began, as it was when the chat was opened.
  const [fresh, setFresh] = useState<{ id: string; first?: string }>()

  if (fresh?.id !== id && row && detail.data && detail.isFetchedAfterMount)
    setFresh({ id, first: firstUnread(kept, row, !channel) })

  const seq = row?.activitySeq ?? 0
  const marked = useRef(0)
  const { code } = detail.error instanceof ApiError ? detail.error : {}
  const gone = code === 'not_found' || code === 'forbidden'

  return {
    status: gone
      ? ('gone' as const)
      : detail.data
        ? ('ready' as const)
        : detail.isError
          ? ('failed' as const)
          : ('loading' as const),
    chat,
    channel,
    owner: row?.isOwner,
    pending: !!detail.data?.pendingPosts?.length || drafts.some((d) => d.state !== 'failed'),
    posts: kept,
    livePlace: focused && place && turn && !turn.ended ? place : undefined,
    firstUnread: fresh?.id === id ? fresh.first : undefined,
    older,
    runs,
    queue: queued ?? NO_QUEUE,
    ...useActions(place, id, known),
    markRead: useCallback(() => {
      if (!place || seq <= marked.current) return
      const { api, server } = place

      marked.current = seq
      api
        .send('POST', `${pathOf(id, '/read')}?teamId=${encodeURIComponent(server.teamId)}`, { seq })
        .then(() =>
          queryClient.invalidateQueries({
            queryKey: keys.conversations(server.id, server.teamId),
          }),
        )
        // The next message, or the next visit, marks it.
        .catch(() => (marked.current = 0))
    }, [place, seq, id]),
    refresh: detail.refetch,
  }
}
