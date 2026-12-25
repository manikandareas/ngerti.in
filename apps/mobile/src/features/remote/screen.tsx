// A Computer's screen, with the phone as its trackpad and keyboard.
import { useRouter } from 'expo-router'
import { ChevronLeft, Hand, Keyboard as Keys, RotateCw, ZoomIn, ZoomOut } from 'lucide-react-native'
import { useEffect, useRef, useState } from 'react'
import { TextInput, useWindowDimensions, View } from 'react-native'
import {
  KeyboardAvoidingView,
  useReanimatedKeyboardAnimation,
} from 'react-native-keyboard-controller'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ScopedTheme } from 'uniwind'

import { useConversations, useDevices } from '../../api/hooks'
import { copy } from '../../copy'
import { NavBar } from '../../kit/bars'
import { BigButton, IconButton } from '../../kit/buttons'
import { haptics } from '../../kit/haptics'
import { useInsets } from '../../kit/insets'
import { LightStatusBar } from '../../kit/light-status-bar'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'
import { botOf, byId } from '../chat/bots'
import { deviceOf } from '../office/rooms'

import { Pad } from './pad'
import { PadWords } from './pad-words'
import { keyEvent, keysym, pointerEvent, straight, typed } from './rfb-input'
import { Stage } from './stage'
import { createTrackpad, LEFT, RIGHT } from './trackpad'
import { useRemote } from './use-remote'

import type { RemoteOwner, RemoteState } from './socket'
import type { Size } from './stage'
import type { TextInputInstance } from 'react-native'

const CLICKS = [LEFT, RIGHT]
const PICTURE = 300
/** What the picture gives to the pad while the keyboard is up. */
const GIVEN = 90

/** Whose screen this is: the Computer it is on, and the Bot that works there. */
function useOwner(owner: RemoteOwner) {
  const rows = useConversations().data
  const devices = useDevices().data
  const row =
    'sessionId' in owner ? rows?.find(({ sessionId }) => sessionId === owner.sessionId) : undefined
  const bot = row && rows && botOf(row, byId(rows))
  const at = deviceOf(row?.runtimeId)
  const device = devices?.find(({ deviceId, desktopRuntimeId }) =>
    'runtimeId' in owner ? desktopRuntimeId === owner.runtimeId : deviceId === at,
  )

  return { row, bot, name: device?.label ?? copy().remote.title }
}

function noteOf(state: RemoteState, bot?: string): string {
  const words = copy().remote

  switch (state.state) {
    case 'opening':
      return words.opening
    case 'asking':
      return words.asking
    case 'human':
      return words.mine
    case 'closed':
      return state.reason === 'unavailable' ? words.asleep : words.cut
    default:
      return bot ? words.holds(bot) : words.watching
  }
}

function actionOf({ state }: RemoteState, bot?: string): string {
  const words = copy().remote

  if (state === 'closed') return words.again
  if (state === 'human') return words.give(bot)

  return state === 'asking' ? words.asking : words.take
}

export function RemoteScreen({ owner }: { owner: RemoteOwner }) {
  const router = useRouter()
  const { remote, state, round, again } = useRemote(owner)
  const { row, bot, name } = useOwner(owner)
  const window = useWindowDimensions()
  const { bottom } = useInsets()
  const edges = useSafeAreaInsets()
  const [seen, setSeen] = useState<{ round: number; size: Size }>()
  // Another connection says its size again. Until then it is not ready for a click.
  const desk = seen?.round === round ? seen.size : undefined
  const [near, setNear] = useState(true)
  const [clicks, setClicks] = useState(0)
  const x = useSharedValue(0)
  const y = useSharedValue(0)
  const pad = useRef<ReturnType<typeof createTrackpad>>(null)
  const input = useRef<TextInputInstance>(null)
  const text = useRef('')
  const words = copy().remote
  const wide = window.width > window.height
  const mine = state.state === 'human'
  const held = useRef(false)
  const keys = useReanimatedKeyboardAnimation()
  const picture = useAnimatedStyle(() => ({
    height: wide ? window.height + keys.height.get() : PICTURE - GIVEN * keys.progress.get(),
  }))
  const hint = useAnimatedStyle(() => ({ opacity: 1 - keys.progress.get() }))
  const buttons = useAnimatedStyle(() => ({
    paddingBottom: bottom + 6 - (bottom - 4) * keys.progress.get(),
  }))

  // Taking the screen starts from where the pointer is.
  useEffect(() => {
    if (!mine || !desk) return
    let down = 0
    const trackpad = createTrackpad(
      desk,
      { x: x.get(), y: y.get() },
      {
        point: (at, buttons) => {
          x.set(at.x)
          y.set(at.y)
          remote.current?.send(pointerEvent(at.x, at.y, buttons))
          // The wheel is buttons too, and shows by itself.
          if (CLICKS.includes(down) && !buttons) setClicks((now) => now + 1)
          down = buttons
        },
        hold: haptics.threshold,
      },
    )
    const { x: left, y: top } = trackpad.at()

    pad.current = trackpad
    remote.current?.send(pointerEvent(left, top, 0))

    return () => {
      trackpad.cancel()
      pad.current = null
    }
  }, [mine, desk, remote, x, y])
  useEffect(() => {
    if (!mine) input.current?.blur()
    // Giving it back is done once the server says so.
    if (mine === held.current || state.state === 'asking') return
    held.current = mine
    if (mine) {
      haptics.success()
      snack.show({ text: words.took(bot?.title) })

      return
    }
    if (bot && state.state === 'watching') snack.show({ text: words.gave(bot.title) })
  }, [mine, bot, state, words])

  function type(keys: string[]) {
    for (const key of keys)
      for (const down of [true, false]) remote.current?.send(keyEvent(keysym(key), down))
  }

  const closed = state.state === 'closed' ? state : undefined
  const note = noteOf(state, bot?.title)
  const act = {
    icon: closed ? RotateCw : Hand,
    label: actionOf(state, bot?.title),
    disabled:
      closed?.reason === 'denied' || state.state === 'asking' || (!closed && !mine && !desk),
    onPress: () => {
      if (closed) again()
      else if (mine) remote.current?.release()
      else remote.current?.ask()
    },
  }
  // A Computer too old to be controlled is only watched.
  const watchOnly = state.state === 'unsupported'
  const zoom = {
    icon: near ? ZoomOut : ZoomIn,
    label: near ? words.whole : words.near,
    onPress: () => setNear(!near),
  }
  const keyboard = {
    icon: Keys,
    label: words.keyboard,
    disabled: !mine,
    onPress: () => (input.current?.isFocused() ? input.current.blur() : input.current?.focus()),
  }

  return (
    <ScopedTheme theme="stage">
      <LightStatusBar />
      <KeyboardAvoidingView behavior="padding" className="flex-1 bg-surface-canvas">
        {!wide && (
          <NavBar
            title={name}
            note={note}
            className="bg-surface-canvas"
            right={<IconButton {...zoom} />}
          />
        )}
        <Animated.View style={picture}>
          {/* Another connection needs another decoder, and Expo ties a ref to its first web view. */}
          <Stage
            key={round}
            remote={remote}
            desk={desk}
            spot={{ x, y }}
            near={near}
            mine={mine}
            clicks={clicks}
            label={`${words.title} ${name}. ${note}`}
            onDesk={(size) => {
              x.set(size.width / 2)
              y.set(size.height / 2)
              setSeen({ round, size })
            }}
          />
        </Animated.View>
        <Pad
          enabled={mine}
          over={wide}
          onTouch={(touches) => pad.current?.touch(touches)}
          onCancel={() => pad.current?.cancel()}
        >
          <Animated.View style={hint}>
            <PadWords state={state} bot={bot} row={row} over={wide} />
          </Animated.View>
        </Pad>
        {wide ? (
          <View
            pointerEvents="box-none"
            style={{ paddingLeft: edges.left + 8, paddingRight: edges.right + 8, paddingTop: 12 }}
            className="absolute inset-0 flex-row items-start gap-2"
          >
            <IconButton
              icon={ChevronLeft}
              label={copy().common.back}
              onPress={() => router.back()}
              className="bg-black/60"
            />
            <View
              pointerEvents="none"
              className="min-h-11 justify-center rounded-full bg-black/60 px-4"
            >
              <T className="text-[14px]">{note}</T>
            </View>
            <View pointerEvents="none" className="flex-1" />
            <IconButton {...zoom} className="bg-black/60" />
            {!watchOnly && !closed && <IconButton {...keyboard} className="bg-black/60" />}
            {!watchOnly && <IconButton {...act} filled className={mine ? 'opacity-80' : ''} />}
          </View>
        ) : (
          !watchOnly && (
            <Animated.View style={buttons} className="flex-row gap-2.5 px-3 pt-3">
              <BigButton
                className="flex-1"
                tone={mine ? 'quiet' : 'primary'}
                icon={act.icon}
                onPress={act.onPress}
                disabled={act.disabled}
              >
                {act.label}
              </BigButton>
              {!closed && <IconButton {...keyboard} className="size-[52px] bg-surface-sunken" />}
            </Animated.View>
          )
        )}
        {/* What the system keyboard types into. It is never seen: the Computer shows the text. */}
        <TextInput
          ref={input}
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          onChangeText={(written) => {
            const next = straight(written)

            type(typed(text.current, next))
            text.current = next
          }}
          onKeyPress={({ nativeEvent: { key } }) => {
            // Nothing here to delete, but there may be on the Computer.
            if (key === 'Backspace' && !text.current) type(['\b'])
          }}
          onSubmitEditing={() => type(['\n'])}
          submitBehavior="submit"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          spellCheck={false}
          smartInsertDelete={false}
          keyboardAppearance="dark"
          caretHidden
          className="absolute bottom-0 left-0 size-px opacity-0"
        />
      </KeyboardAvoidingView>
    </ScopedTheme>
  )
}
