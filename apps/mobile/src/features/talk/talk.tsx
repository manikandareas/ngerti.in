// Hold to talk, slide to a Bot, let go to send. A tap writes instead.
import { useRouter } from 'expo-router'
import { Mic } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { Platform, useWindowDimensions, View } from 'react-native'
import {
  GestureDetector,
  useCompetingGestures,
  usePanGesture,
  useTapGesture,
} from 'react-native-gesture-handler'
import Animated, {
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { useConversations } from '../../api/hooks'
import { copy } from '../../copy'
import { haptics } from '../../kit/haptics'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { EASE_OUT } from '../../kit/motion'
import { snack } from '../../kit/snack'

import { aimAt, cancels } from './aim'
import { access, askAccess, listen, prepare } from './listen'
import { give, newTask } from './new-task'
import { CROSS, NOBODY, Overlay } from './overlay'
import { crew, seated } from './who'

import type { Listening } from './listen'

const ios = Platform.OS === 'ios'
const HOLD_MS = 220
const SLOW_MS = 300
const SIZE = 66
const MOVE = { duration: 240, easing: EASE_OUT }

type State = 'off' | 'starting' | 'slow' | 'hearing' | 'refused'

export function Talk() {
  const router = useRouter()
  const rows = useConversations().data
  const { bottom, tabs, top } = useInsets()
  const { width, height } = useWindowDimensions()
  const [state, setState] = useState<State>('off')
  const [text, setText] = useState('')
  const [aimed, setAimed] = useState(NOBODY)
  const listening = useRef<Listening>(null)
  const held = useRef(false)
  const slow = useRef<ReturnType<typeof setTimeout>>(undefined)
  const aim = useSharedValue(NOBODY)
  const level = useSharedValue(0)
  const raised = useSharedValue(0)
  const words = copy().talk
  const bots = crew(rows ?? [])
  const first = bots.at(0)
  const seats = seated(bots)
  const baseY = height - bottom - 31

  useEffect(() => {
    void prepare()

    return () => {
      clearTimeout(slow.current)
      listening.current?.cancel()
    }
  }, [])

  function show(next: State) {
    setState(next)
    raised.set(withTiming(next === 'off' ? 0 : 1, MOVE))
  }

  function close() {
    clearTimeout(slow.current)
    listening.current = null
    show('off')
    setAimed(NOBODY)
    aim.set(NOBODY)
    level.set(0)
  }

  function begin() {
    haptics.threshold()
    setText('')
    show('starting')
    slow.current = setTimeout(() => setState((now) => (now === 'starting' ? 'slow' : now)), SLOW_MS)
    listening.current = listen(
      bots.map(({ title }) => title),
      {
        start: () => setState((now) => (now === 'off' ? now : 'hearing')),
        text: setText,
        level: (now) => level.set(now),
        broken: (heard) => {
          close()
          newTask.write({ text: heard, note: heard ? words.broken : words.deaf })
        },
      },
    )
  }

  async function hold() {
    held.current = true
    const now = await access()

    // Let go already.
    if (now === 'yes') return held.current ? begin() : undefined
    if (now === 'no') return show('refused')
    // The system's question takes the finger's place, so this hold ends here.
    if ((await askAccess()) === 'yes') snack.show({ text: words.ready })
    else show('refused')
  }

  async function letGo(on: number, taken: boolean) {
    const now = listening.current

    held.current = false
    if (!now) return
    listening.current = null
    if (on === CROSS) {
      now.cancel()

      return close()
    }
    const bot = seats[on] ?? first

    // A call or an alert took the screen: what was said is not sent, and not lost.
    if (taken) {
      const heard = now.cancel()

      close()
      if (heard) newTask.write({ text: heard, to: bot?.sessionId, note: words.broken })

      return
    }
    const said = await now.finish()

    close()
    if (!said || !bot) return snack.show({ text: words.nothing })
    const chat = give(bot.sessionId, rows ?? [], said)

    haptics.success()
    snack.show({ text: words.sent(bot.title), see: () => router.push(`/chat/${chat}`) })
  }

  function pointAt(next: number) {
    setAimed(next)
    if (next >= 0) haptics.select()
  }

  const pan = usePanGesture({
    activateAfterLongPress: HOLD_MS,
    onActivate: () => scheduleOnRN(hold),
    onUpdate: ({ absoluteX, absoluteY }) => {
      const next = cancels(absoluteX, absoluteY, width, top)
        ? CROSS
        : (aimAt(absoluteX - width / 2, absoluteY - baseY) ?? NOBODY)

      if (next === aim.get()) return
      aim.set(next)
      scheduleOnRN(pointAt, next)
    },
    onDeactivate: ({ canceled }) => scheduleOnRN(letGo, aim.get(), canceled),
  })
  const tap = useTapGesture({ onActivate: () => scheduleOnRN(newTask.write) })
  const gesture = useCompetingGestures(pan, tap)
  const moved = useAnimatedStyle(() => ({
    borderRadius: interpolate(raised.get(), [0, 1], [ios ? SIZE / 2 : 20, SIZE / 2]),
    transform: [
      // Android keeps it in the corner until it is held.
      { translateX: ios ? 0 : interpolate(raised.get(), [0, 1], [0, SIZE / 2 + 19 - width / 2]) },
      { translateY: ios ? 0 : interpolate(raised.get(), [0, 1], [0, tabs - bottom - 6]) },
      { scale: 1 + raised.get() * 0.18 },
    ],
  }))

  if (!first) return null

  return (
    <View pointerEvents="box-none" className="absolute inset-0">
      {state !== 'off' && (
        <Overlay
          state={state}
          text={text}
          seats={seats}
          first={first}
          aim={aim}
          aimed={aimed}
          level={level}
          onClose={() => {
            listening.current?.cancel()
            close()
          }}
          onWrite={() => {
            close()
            newTask.write()
          }}
        />
      )}
      {state !== 'refused' && (
        <GestureDetector gesture={gesture}>
          <Animated.View
            accessible
            accessibilityRole="button"
            accessibilityLabel={words.label}
            accessibilityHint={words.hint}
            onAccessibilityTap={() => newTask.write()}
            style={[
              { width: SIZE, height: SIZE, bottom: ios ? bottom - 2 : tabs - 8 },
              ios ? { left: width / 2 - SIZE / 2 } : { right: 19 },
              moved,
            ]}
            className="absolute items-center justify-center bg-accent-primary"
          >
            <Icon of={Mic} size={27} stroke={2} className="text-onattention" />
          </Animated.View>
        </GestureDetector>
      )}
    </View>
  )
}
