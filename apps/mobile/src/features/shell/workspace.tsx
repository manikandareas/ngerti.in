import { useRouter } from 'expo-router'
import { Menu } from 'lucide-react-native'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { BackHandler, Keyboard, useWindowDimensions, View } from 'react-native'
import {
  GestureDetector,
  usePanGesture,
  useTapGesture,
  useCompetingGestures,
} from 'react-native-gesture-handler'
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  useReducedMotion,
  withTiming,
} from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'

import { useServer } from '../../api/use-server'
import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { useInsets } from '../../kit/insets'
import { EASE_OUT } from '../../kit/motion'
import { initials } from '../../kit/person'
import { Press } from '../../kit/press'
import { BottomSheet } from '../../kit/sheet'
import { T } from '../../kit/text'
import { useDecisions } from '../deck/use-decisions'

import { ServerSheet } from './server-sheet'
import { GroupForm } from './start-sheet'
import { WorkspaceRows } from './workspace-rows'

export function Profile({ embedded = false }: { embedded?: boolean }) {
  const server = useServer()?.server
  const router = useRouter()

  return (
    <Press
      accessibilityLabel={copy().mobile.settings}
      onPress={() => router.push('/account')}
      className={`size-11 items-center justify-center rounded-full ${embedded ? '' : 'border border-line-control bg-surface-raised'}`}
    >
      <T className="text-[15px] font-semibold">
        {initials(server?.user.name || server?.name || 'N')}
      </T>
    </Press>
  )
}

const OpenWorkspace = createContext<(() => void) | undefined>(undefined)

export function WorkspaceMenu({
  className = 'border border-line-control bg-surface-raised',
}: {
  className?: string
}) {
  const open = useContext(OpenWorkspace)
  const { waiting } = useDecisions()
  const words = copy()

  return (
    <View>
      <IconButton icon={Menu} label={words.mobile.menu} onPress={open} className={className} />
      {!!waiting.length && (
        <View
          pointerEvents="none"
          className="absolute right-0.5 top-0.5 size-2.5 rounded-full border-2 border-surface-raised bg-accent-primary"
        />
      )}
    </View>
  )
}

export function WorkspaceFrame({ children }: { children: React.ReactNode }) {
  const { width: screenWidth, height } = useWindowDimensions()
  const { top, bottom } = useInsets()
  const verticalInset = Math.max(28, top - 8)
  const width = Math.min(screenWidth * 0.82, 390)
  const progress = useSharedValue(0)
  const reduced = useReducedMotion()
  const [mounted, setMounted] = useState(false)
  const drawer = useAnimatedStyle(() => ({
    transform: [{ translateX: (progress.get() - 1) * width }],
  }))
  const page = useAnimatedStyle(() => {
    // Keep the left edge against the drawer without reflowing the conversation during a drag.
    const offset = progress.get()
    const inset = verticalInset * offset

    return {
      borderRadius: 34 * offset,
      transformOrigin: 'left center',
      transform: [{ translateX: offset * width }, { scale: 1 - (2 * inset) / height }],
    }
  })
  const shade = useAnimatedStyle(() => ({
    opacity: progress.get(),
    borderRadius: 34 * progress.get(),
  }))
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [sheet, setSheet] = useState<'servers' | 'group'>()
  const pending = useRef<() => void>(undefined)
  const words = copy()
  const dismiss = () => {
    pending.current?.()
    pending.current = undefined
  }

  const show = () => {
    Keyboard.dismiss()
    setMounted(true)
    setOpen(true)
    progress.set(withTiming(1, { duration: reduced ? 0 : 260, easing: EASE_OUT }))
  }
  const close = () => setOpen(false)
  const start = useSharedValue(1)
  const pan = usePanGesture({
    activeOffsetX: [-8, 8],
    failOffsetY: [-14, 14],
    onActivate: () => {
      start.set(progress.get())
    },
    onUpdate: ({ translationX }) => {
      progress.set(Math.max(0, Math.min(1, start.get() + translationX / width)))
    },
    onDeactivate: ({ velocityX, canceled }) => {
      if (!canceled && (velocityX < -600 || (velocityX < 600 && progress.get() < 0.65))) {
        scheduleOnRN(close)
      } else {
        progress.set(withTiming(1, { duration: reduced ? 0 : 180, easing: EASE_OUT }))
      }
    },
  })
  const tap = useTapGesture({ onActivate: () => scheduleOnRN(close) })
  const gesture = useCompetingGestures(pan, tap)

  useEffect(() => {
    if (!mounted) return
    if (open) {
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        setOpen(false)

        return true
      })

      return () => back.remove()
    }
    progress.set(
      withTiming(0, { duration: reduced ? 0 : 220, easing: EASE_OUT }, (done) => {
        if (done) scheduleOnRN(setMounted, false)
      }),
    )
  }, [mounted, open, progress, reduced])

  return (
    <OpenWorkspace.Provider value={show}>
      <View className="flex-1 overflow-hidden bg-surface-canvas">
        {mounted && (
          <Animated.View
            accessibilityViewIsModal
            onAccessibilityEscape={close}
            pointerEvents={open ? 'auto' : 'none'}
            style={[{ width, paddingTop: top + 4, paddingBottom: bottom }, drawer]}
            className="absolute inset-y-0 left-0 bg-surface-canvas px-4"
          >
            <WorkspaceRows close={close} setSheet={setSheet} />
          </Animated.View>
        )}
        <Animated.View
          style={page}
          className={`flex-1 bg-surface-canvas ${mounted ? 'overflow-hidden shadow-[-4px_0_18px_rgba(0,0,0,0.09)]' : ''}`}
        >
          <View
            className="flex-1"
            pointerEvents={mounted ? 'none' : 'auto'}
            accessibilityElementsHidden={mounted}
            importantForAccessibility={mounted ? 'no-hide-descendants' : 'auto'}
          >
            {children}
          </View>
          {mounted && (
            <GestureDetector gesture={gesture}>
              <Animated.View
                style={shade}
                className="absolute inset-0 justify-center border border-line-control bg-surface-sunken/65"
                accessible
                accessibilityRole="button"
                accessibilityLabel={words.common.close}
                onAccessibilityTap={close}
              >
                <View
                  pointerEvents="none"
                  className="ml-2.5 h-10 w-1 rounded-full bg-tertiary/55"
                />
              </Animated.View>
            </GestureDetector>
          )}
        </Animated.View>
      </View>
      <ServerSheet open={sheet === 'servers'} onClose={() => setSheet(undefined)} />
      <BottomSheet
        open={sheet === 'group'}
        title={words.mobile.newGroup}
        onClose={() => setSheet(undefined)}
        onGone={dismiss}
      >
        {sheet === 'group' && (
          <GroupForm
            onCreated={(id) => {
              pending.current = () => router.push(`/chat/${id}`)
              setSheet(undefined)
            }}
          />
        )}
      </BottomSheet>
    </OpenWorkspace.Provider>
  )
}
