// A computer drawn as a room: its Bots sit at their desks, and its lights are its power state.
import { useEffect, useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'

import { copy } from '../../copy'
import { Sprite } from '../../kit/face'
import { everyFrame } from '../../kit/face-frames'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'

import { PixelArt } from './art'
import { desk, rooms } from './scene'

import type { RoomKind } from './scene'
import type { FaceOf } from '../../kit/face'
import type { BotState } from '../chat/bots'

export const ROOM_HEIGHT = 424
const DESK = [38, 17] as const

export type RoomBot = {
  id: string
  name: string
  of: FaceOf
  state: BotState
}
export type RoomComputer = {
  id: string
  name: string
  kind: RoomKind
  power: 'on' | 'off' | 'waking'
  /** Only a computer the server can start has a lamp button. */
  canWake: boolean
}

function Dots() {
  const [dots, setDots] = useState(3)
  const reduced = useReducedMotion()

  useEffect(
    () => (reduced ? undefined : everyFrame((now) => setDots((Math.floor(now / 400) % 3) + 1))),
    [reduced],
  )

  return (
    <View className="h-1 w-4 flex-row gap-0.5">
      {[1, 2, 3].map((dot) => (
        <View key={dot} className={`size-1 bg-[#2c2b3d] ${dot > dots ? 'opacity-0' : ''}`} />
      ))}
    </View>
  )
}

/** A speech balloon with stepped corners, like the rest of the pixel art. */
function Balloon({ says }: { says: 'dots' | '?' | 'zz' }) {
  const paper = says === '?' ? 'bg-accent-primary' : 'bg-[#fffaf0]'

  return (
    <View className="h-7 w-9">
      <View className={`absolute inset-x-1 top-0 h-[22px] ${paper}`} />
      <View className={`absolute inset-x-0 top-1 h-[14px] ${paper}`} />
      <View className={`absolute left-[14px] top-[22px] h-1 w-2 ${paper}`} />
      <View className={`absolute left-[14px] top-[26px] h-0.5 w-1 ${paper}`} />
      <View className="h-[22px] items-center justify-center">
        {says === 'dots' ? (
          <Dots />
        ) : (
          <T allowFontScaling={false} className="text-[16px] font-extrabold text-[#2c2b3d]">
            {says}
          </T>
        )}
      </View>
    </View>
  )
}

function Lights({ on }: { on: boolean }) {
  const reduced = useReducedMotion()
  const dark = useSharedValue(on ? 0 : 0.66)
  const shade = useAnimatedStyle(() => ({ opacity: dark.get() }))

  useEffect(() => {
    dark.set(withTiming(on ? 0 : 0.66, { duration: reduced ? 0 : 500, easing: Easing.steps(4) }))
  }, [dark, on, reduced])

  return (
    <Animated.View pointerEvents="none" style={shade} className="absolute inset-0 bg-[#0d0b16]" />
  )
}

export function Room({
  computer,
  bots,
  current,
  onBot,
  onBotHold,
  onWake,
}: {
  computer: RoomComputer
  /** At most three are drawn; the caller puts the most relevant first. */
  bots: RoomBot[]
  /** Only the room on screen moves. */
  current: boolean
  onBot: (bot: RoomBot) => void
  onBotHold?: (bot: RoomBot) => void
  onWake: () => void
}) {
  const { width } = useWindowDimensions()
  const on = computer.power === 'on'
  const words = copy().office
  const crew = bots.slice(0, 3)
  const slot = Math.min(152, Math.floor(width / Math.max(1, crew.length)) - 4)
  const label = [
    `${computer.name}, ${words.power[computer.power]}.`,
    ...crew.map((bot) => `${bot.name}, ${on ? words.state[bot.state] : words.asleep}.`),
  ].join(' ')

  return (
    <View style={{ width, height: ROOM_HEIGHT }} className="overflow-hidden">
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        className="absolute inset-0"
      >
        <PixelArt
          parts={rooms[computer.kind]}
          width={width}
          height={ROOM_HEIGHT}
          grid={[100, 100]}
          moving={current && on}
        />
        <Lights on={on} />
      </View>
      <View
        className="absolute inset-x-0 bottom-4 flex-row justify-evenly"
        pointerEvents="box-none"
      >
        {crew.map((bot) => (
          <Press
            key={bot.id}
            accessibilityLabel={`${bot.name}, ${on ? words.state[bot.state] : words.asleep}`}
            accessibilityActions={onBotHold && [{ name: 'page', label: words.botPage }]}
            onAccessibilityAction={() => onBotHold?.(bot)}
            onPress={() => onBot(bot)}
            onLongPress={onBotHold && (() => onBotHold(bot))}
            style={{ width: slot }}
            className="items-center"
          >
            {on && bot.state === 'idle' ? (
              <View className="h-7" />
            ) : (
              <Balloon says={!on ? 'zz' : bot.state === 'asks' ? '?' : 'dots'} />
            )}
            <View className="-mt-1">
              <Sprite
                avatar={bot.of.avatar}
                size={96}
                dark={!on}
                state={!current || !on ? 'still' : bot.state === 'working' ? 'working' : 'idle'}
              />
            </View>
            <View className="-mt-7">
              <PixelArt
                parts={desk(on && bot.state === 'working')}
                width={slot}
                height={(slot / DESK[0]) * DESK[1]}
                grid={DESK}
                moving={current}
              />
            </View>
            <View className="mt-1.5 max-w-full rounded-md bg-[#201d2c] px-2 py-0.5">
              <T
                numberOfLines={1}
                maxFontSizeMultiplier={1.3}
                className="text-[13px] font-semibold text-white"
              >
                {bot.name}
              </T>
            </View>
          </Press>
        ))}
      </View>
      {!on && (
        <View className="absolute inset-x-0 top-[34%] items-center" pointerEvents="box-none">
          {computer.canWake ? (
            <Press
              disabled={computer.power === 'waking'}
              onPress={onWake}
              haptic
              className="min-h-11 justify-center rounded-full bg-[#ffcc81] px-5"
            >
              <T className="text-[15px] font-semibold text-[#2c1f1a]">
                {computer.power === 'waking' ? words.waking : words.wake}
              </T>
            </Press>
          ) : (
            <T className="rounded-md bg-[#201d2c] px-3 py-1.5 text-[15px] text-white">
              {words.wakeFromMac}
            </T>
          )}
        </View>
      )}
    </View>
  )
}
