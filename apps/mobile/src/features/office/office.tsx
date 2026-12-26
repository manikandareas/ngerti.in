// The first tab: which computer is awake, who is working, and the one thing that waits on you.
import { useIsFocused, useRouter } from 'expo-router'
import { openBrowserAsync } from 'expo-web-browser'
import { CalendarClock, Search } from 'lucide-react-native'
import { useEffect, useMemo, useState } from 'react'
import { RefreshControl, ScrollView, useWindowDimensions, View } from 'react-native'

import { useServerConfig } from '../../api/config'
import { useConversations, useDevices, useRoutines } from '../../api/hooks'
import { useServer } from '../../api/use-server'
import { copy } from '../../copy'
import { when } from '../../copy/time'
import { IconButton } from '../../kit/buttons'
import { Elapsed } from '../../kit/elapsed'
import { Face } from '../../kit/face'
import { stillFace } from '../../kit/face-frames'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Person } from '../../kit/person'
import { Press } from '../../kit/press'
import { usePull } from '../../kit/pull'
import { Heading, Row } from '../../kit/rows'
import { Empty, Failed, LoadingRows } from '../../kit/state'
import { useNow, useOnline } from '../../kit/use-now'
import { saveSnapshot } from '../../system/widget-store'
import { useAccount } from '../account/account'
import { chatWith } from '../chat/bots'
import { useDecisions } from '../deck/use-decisions'
import { ServerSheet } from '../shell/server-sheet'

import { PixelArt } from './art'
import { nowRows } from './now'
import { ROOM_HEIGHT } from './room'
import { rooms } from './rooms'
import { rooms as scenes } from './scene'
import { RoomStrip } from './strip'
import { TopBar } from './top-bar'
import { useWake } from './use-wake'
import { Waiting } from './waiting'

import type { NowRow } from './now'
import type { RoomBot } from './room'

const MINUTE_MS = 60_000

export function Office() {
  const router = useRouter()
  const focused = useIsFocused()
  const online = useOnline()
  const { clear } = useInsets()
  const active = useServer()
  const web = useServerConfig().data?.webUrl ?? active?.server.origin
  const devices = useDevices()
  const conversations = useConversations()
  const routines = useRoutines()
  const { waiting } = useDecisions()
  const { waking, wake } = useWake()
  const { person } = useAccount()
  const now = useNow(MINUTE_MS, focused)
  const [choosing, setChoosing] = useState(false)
  const words = copy().office
  const rows = conversations.data
  const views = useMemo(
    () =>
      devices.data &&
      rows &&
      rooms(devices.data, rows, new Set(waiting.map(({ sessionId }) => sessionId))),
    [devices.data, rows, waiting],
  )
  const list = nowRows(rows ?? [], routines.data ?? [], now)
  const server = active?.server
  const at = conversations.dataUpdatedAt
  const next = useMemo(
    () =>
      routines.data?.reduce<number | undefined>((best, entry) => {
        const time = Date.parse(entry.nextRunAt ?? '')

        return entry.enabled && time > now && time < (best ?? Infinity) ? time : best
      }, undefined),
    [routines.data, now],
  )

  useEffect(() => {
    if (!server || !views || !at) return
    // A widget container can be unavailable on an unsigned simulator build.
    try {
      saveSnapshot(server, views, waiting.length, next, at, (recipe) => stillFace(recipe, 128))
    } catch {
      // A later Office refresh retries without blocking the list.
    }
  }, [at, next, server, views, waiting.length])
  const chat = (id: string) => router.push(`/chat/${id}`)
  const refresh = () =>
    Promise.all([devices.refetch(), conversations.refetch(), routines.refetch()])
  const pull = usePull(refresh)

  function openBot(bot: RoomBot) {
    const asked = waiting.find(({ sessionId }) => sessionId === bot.id)

    if (bot.state === 'asks')
      router.push({ pathname: '/deck', params: asked ? { key: asked.key } : {} })
    else chat(chatWith(bot.id, rows ?? []))
  }

  return (
    <View className="flex-1 bg-surface-canvas">
      <TopBar server={active?.server.name ?? ''} online={online} onServer={() => setChoosing(true)}>
        <IconButton
          icon={Search}
          label={copy().search.title}
          onPress={() => router.push('/search')}
          className="bg-surface-sheet"
        />
        <Press
          accessibilityLabel={copy().account.open}
          onPress={() => router.push('/account')}
          className="rounded-full border-2 border-surface-sheet"
        >
          <Person
            name={person?.name ?? active?.server.user.name ?? ''}
            photo={person?.photo}
            size={40}
          />
        </Press>
      </TopBar>
      <ScrollView
        contentContainerStyle={{ paddingBottom: clear }}
        refreshControl={<RefreshControl {...pull} />}
      >
        {views?.length ? (
          <RoomStrip
            key={active?.server.id}
            rooms={views}
            waking={waking}
            offlineSince={online ? undefined : devices.dataUpdatedAt}
            active={focused}
            onBot={openBot}
            onBotHold={(bot) => router.push(`/bot/${bot.id}`)}
            onWake={(room) => void wake(room)}
          />
        ) : (
          <EmptyRoom dim={!views} />
        )}
        {views ? (
          <>
            {!views.length && (
              <Empty action={words.addComputer} onAction={() => web && void openBrowserAsync(web)}>
                {words.noComputer}
              </Empty>
            )}
            <Waiting decisions={waiting} onOpen={() => router.push('/deck')} />
            {list.length > 0 && <Heading>{words.now}</Heading>}
            {list.map((item) => (
              <NowLine key={item.key} item={item} now={now} onOpen={chat} />
            ))}
          </>
        ) : devices.isError || conversations.isError ? (
          <Failed onRetry={() => void refresh()} />
        ) : (
          <LoadingRows />
        )}
      </ScrollView>
      <ServerSheet open={choosing} onClose={() => setChoosing(false)} />
    </View>
  )
}

/** The room before anyone is in it, or before this phone knows who is. */
function EmptyRoom({ dim }: { dim: boolean }) {
  const { width } = useWindowDimensions()

  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={dim ? 'opacity-40' : ''}
    >
      <PixelArt
        parts={scenes.study}
        width={width}
        height={ROOM_HEIGHT}
        grid={[100, 100]}
        moving={false}
      />
    </View>
  )
}

function NowLine({
  item,
  now,
  onOpen,
}: {
  item: NowRow
  now: number
  onOpen: (session: string) => void
}) {
  const words = copy().office

  if (item.kind === 'routine')
    return (
      <Row
        lead={
          <View className="size-12 items-center justify-center rounded-full bg-surface-sunken">
            <Icon of={CalendarClock} className="text-secondary" />
          </View>
        }
        title={item.title}
        note={words.next(when(item.at, now), item.bot)}
      />
    )
  const note =
    item.kind === 'run'
      ? item.note
      : item.kind === 'failed'
        ? copy().code.states.failed
        : words.ready

  return (
    <Row
      lead={<Face of={item.face ?? { avatar: item.sessionId }} />}
      title={item.title}
      note={note}
      label={`${item.title}, ${note}`}
      end={item.kind === 'run' && item.startedAt ? <Elapsed since={item.startedAt} /> : undefined}
      onPress={() => onOpen(item.sessionId)}
    />
  )
}
