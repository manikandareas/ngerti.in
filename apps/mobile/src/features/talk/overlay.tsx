// The dark page while someone talks: their words, whom they reach, and how loud they are.
import { X } from 'lucide-react-native'
import { useEffect, useRef } from 'react'
import { Linking, ScrollView, useWindowDimensions, View } from 'react-native'
import Animated, {
  FadeIn,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import { ScopedTheme } from 'uniwind'

import { copy } from '../../copy'
import { BigButton, IconButton } from '../../kit/buttons'
import { Face } from '../../kit/face'
import { useInsets } from '../../kit/insets'
import { LightTabStatusBar } from '../../kit/light-status-bar'
import { T } from '../../kit/text'
import { faceOf } from '../chat/bots'

import { FACE, SEATS } from './aim'

import type { AgentConversation } from '../../../../web/src/api/agent-types'
import type { ScrollViewInstance } from 'react-native'
import type { SharedValue } from 'react-native-reanimated'

/** What the finger is on: a seat from 0, no face, or the cross. */
export const NOBODY = -1
export const CROSS = -2

const FADE_MS = 180
const LANDING = { stiffness: 380, damping: 26 }
/** How far each bar follows the voice. */
const BARS = [0.55, 0.85, 1, 0.75, 0.5]

export function Overlay({
  state,
  text,
  seats,
  first,
  aim,
  aimed,
  level,
  onClose,
  onWrite,
}: {
  /** `slow`: the phone is not listening yet, so the first words would be lost. */
  state: 'starting' | 'slow' | 'hearing' | 'refused'
  text: string
  seats: readonly (AgentConversation | undefined)[]
  /** Who gets it when the finger is on nobody. */
  first: AgentConversation
  aim: SharedValue<number>
  aimed: number
  level: SharedValue<number>
  onClose: () => void
  onWrite: () => void
}) {
  const { top, bottom } = useInsets()
  const { height } = useWindowDimensions()
  const words = copy().talk
  const page = useRef<ScrollViewInstance>(null)
  const to = aimed >= 0 ? seats[aimed] : undefined
  const start = { starting: '', slow: words.wait, hearing: words.speak, refused: '' }[state]
  const hint = to ? words.send : words.aim

  return (
    <ScopedTheme theme="stage">
      <Animated.View
        accessibilityViewIsModal
        entering={FadeIn.duration(FADE_MS)}
        exiting={FadeOut.duration(FADE_MS)}
        className="absolute inset-0 bg-[#17131d]"
        style={{ paddingTop: top }}
      >
        <LightTabStatusBar />
        <View className="flex-row justify-end px-3">
          <IconButton
            icon={X}
            label={copy().common.cancel}
            onPress={onClose}
            className={aimed === CROSS ? 'bg-white/25' : ''}
          />
        </View>
        {state === 'refused' ? (
          <View className="gap-6 px-7 pt-4">
            <T className="text-[24px] font-medium leading-[32px]">{words.refused}</T>
            <View className="gap-2.5">
              <BigButton onPress={() => void Linking.openSettings()}>{words.settings}</BigButton>
              <BigButton tone="quiet" onPress={onWrite}>
                {words.write}
              </BigButton>
            </View>
          </View>
        ) : (
          <>
            {/* A long text shows its end: that is what is being said. */}
            <ScrollView
              ref={page}
              scrollEnabled={false}
              onContentSizeChange={() => page.current?.scrollToEnd()}
              style={{ maxHeight: height - top - bottom - 44 - 400 }}
              className="mt-4 px-7"
            >
              <T
                accessibilityLiveRegion="polite"
                maxFontSizeMultiplier={1.3}
                className={`text-[31px] font-medium leading-[39px] tracking-[-0.47px] ${text ? '' : 'text-white/45'}`}
              >
                {text || start}
                {text !== '' && <Caret />}
              </T>
            </ScrollView>
            <T
              style={{ bottom: bottom + 352 }}
              className="absolute inset-x-5 text-center text-white/75"
            >
              {aimed === CROSS ? words.drop : hint}
              {aimed !== CROSS && <T className="font-semibold text-white">{(to ?? first).title}</T>}
            </T>
            <View
              pointerEvents="none"
              style={{ bottom: bottom + 31 }}
              className="absolute left-1/2 size-0"
            >
              {seats.map(
                (bot, seat) =>
                  bot && (
                    <Seat key={bot.sessionId} bot={bot} seat={seat} aim={aim} on={aimed === seat} />
                  ),
              )}
              <View className="absolute -left-[25px] bottom-12 h-[30px] flex-row items-center gap-[5px]">
                {BARS.map((share, bar) => (
                  <Bar key={bar} share={share} level={level} />
                ))}
              </View>
            </View>
          </>
        )}
      </Animated.View>
    </ScopedTheme>
  )
}

function Seat({
  bot,
  seat,
  aim,
  on,
}: {
  bot: AgentConversation
  seat: number
  aim: SharedValue<number>
  on: boolean
}) {
  const reduced = useReducedMotion()
  const landed = useSharedValue(reduced ? 1 : 0)
  const [x, y] = SEATS[seat]

  useEffect(() => {
    landed.set(withDelay(seat * 25, withSpring(1, LANDING)))
  }, [landed, seat])
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: x * landed.get() - FACE / 2 },
      { translateY: y * landed.get() - FACE / 2 },
      { scale: 0.3 + 0.7 * landed.get() },
      { scale: withSpring(aim.get() === seat ? 1.28 : 1, LANDING) },
    ],
  }))

  return (
    <Animated.View style={style} className="absolute">
      {on && <View className="absolute -inset-1 rounded-full border-4 border-accent-primary" />}
      <Face of={faceOf(bot)} size={FACE} state={on ? 'working' : 'still'} />
    </Animated.View>
  )
}

function Bar({ share, level }: { share: number; level: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({
    transform: [{ scaleY: withTiming(0.2 + 0.8 * level.get() * share, { duration: 100 }) }],
  }))

  return <Animated.View style={style} className="h-full w-[6px] bg-accent-primary" />
}

function Caret() {
  const reduced = useReducedMotion()
  const shown = useSharedValue(1)

  useEffect(() => {
    if (reduced) return
    shown.set(
      withRepeat(
        withSequence(
          withDelay(500, withTiming(0, { duration: 0 })),
          withDelay(500, withTiming(1, { duration: 0 })),
        ),
        -1,
      ),
    )
  }, [reduced, shown])
  const style = useAnimatedStyle(() => ({ opacity: shown.get() }))

  return (
    <Animated.Text style={style} className="font-sans text-accent-primary">
      {' '}
      |
    </Animated.Text>
  )
}
