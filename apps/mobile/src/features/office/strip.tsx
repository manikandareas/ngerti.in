// One computer per page: swipe between rooms, and one line below about the room on screen.
import { useMemo, useRef, useState } from 'react'
import { FlatList, useWindowDimensions, View } from 'react-native'

import { copy } from '../../copy'
import { clock } from '../../copy/time'
import { LightTabStatusBar } from '../../kit/light-status-bar'
import { T } from '../../kit/text'

import { Room, ROOM_HEIGHT } from './room'

import type { RoomBot } from './room'
import type { RoomView } from './rooms'

/** Open where something goes on, else at the first computer that is on. */
const firstRoom = (list: readonly RoomView[]) =>
  Math.max(
    0,
    [
      list.findIndex(({ bots }) => bots.some(({ state }) => state !== 'idle')),
      list.findIndex(({ power, bots }) => power === 'on' && bots.length > 0),
    ].find((i) => i >= 0) ?? 0,
  )

function about({ power, total, working, canWake, lastSeenAt }: RoomView, since?: number): string {
  const words = copy().office

  if (since) return words.asOf(clock(since))
  if (power === 'off' && !canWake && lastSeenAt)
    return words.lastSeen(clock(Date.parse(lastSeenAt)))
  if (power !== 'on') return words.power[power]
  if (working) return words.working(working, total)

  return total > 3 ? words.many(total) : words.power.on
}

export function RoomStrip({
  rooms,
  waking,
  offlineSince,
  active,
  onBot,
  onBotHold,
  onWake,
}: {
  rooms: RoomView[]
  waking: ReadonlySet<string>
  /** When the phone lost its connection, the time of what is on screen. */
  offlineSince?: number
  /** False while another page covers this one. */
  active: boolean
  onBot: (bot: RoomBot) => void
  onBotHold?: (bot: RoomBot) => void
  onWake: (room: RoomView) => void
}) {
  const { width } = useWindowDimensions()
  // Chosen once: a room must not slide away because a Bot started to work elsewhere.
  const [start] = useState(() => firstRoom(rooms))
  const [index, setIndex] = useState(start)
  const list = useRef<FlatList<RoomView>>(null)
  const words = copy().office
  const views = useMemo(
    () =>
      rooms.map((room) => ({
        ...room,
        name: room.name || words.elsewhere,
        power: waking.has(room.id) && room.power === 'off' ? ('waking' as const) : room.power,
      })),
    [rooms, waking, words],
  )
  const at = Math.min(index, views.length - 1)
  const room = views[at]
  const show = (next: number) => list.current?.scrollToIndex({ index: next, animated: true })

  return (
    <View>
      {room.power !== 'on' && <LightTabStatusBar />}
      <FlatList
        ref={list}
        horizontal
        pagingEnabled
        data={views}
        extraData={at}
        keyExtractor={({ id }) => id}
        initialScrollIndex={start}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        windowSize={3}
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={({ nativeEvent: { contentOffset } }) =>
          setIndex(Math.max(0, Math.round(contentOffset.x / width)))
        }
        style={{ height: ROOM_HEIGHT }}
        renderItem={({ item, index: i }) => (
          <Room
            computer={item}
            bots={item.bots}
            current={active && i === at}
            onBot={onBot}
            onBotHold={onBotHold}
            onWake={() => onWake(item)}
          />
        )}
      />
      <View
        accessible
        accessibilityRole={views.length > 1 ? 'adjustable' : 'text'}
        accessibilityLabel={`${room.name}, ${about(room, offlineSince)}`}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent: { actionName } }) =>
          show(Math.min(views.length - 1, Math.max(0, at + (actionName === 'increment' ? 1 : -1))))
        }
        className="flex-row items-center gap-3 px-5 pt-3.5"
      >
        <T numberOfLines={1} className="min-w-0 flex-1 text-[15px] text-secondary">
          <T className="text-[15px] font-semibold">{room.name}</T>
          {` · ${about(room, offlineSince)}`}
        </T>
        {views.length > 1 && (
          <View className="flex-row gap-1.5">
            {views.map(({ id }, i) => (
              <View
                key={id}
                className={`size-2 ${i === at ? 'bg-action-primary' : 'bg-line-control'}`}
              />
            ))}
          </View>
        )}
      </View>
    </View>
  )
}
