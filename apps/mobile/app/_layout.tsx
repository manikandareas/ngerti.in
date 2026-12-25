import '../global.css'

import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { Stack, usePathname } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { FullWindowOverlay } from 'react-native-screens'

import { useTeamEvents } from '../src/api/hooks'
import { persistOptions, queryClient } from '../src/api/queries'
import { servers } from '../src/api/servers'
import { useOutboxDelivery } from '../src/features/chat/use-chat'
import { LockGate } from '../src/features/shell/lock-gate'
import { TaskSheet } from '../src/features/talk/task-sheet'
import { SnackHost } from '../src/kit/snack'

const TABS = ['/', '/chats', '/code', '/work']
const cover = { presentation: 'fullScreenModal' } as const

export default function RootLayout() {
  return (
    <GestureHandlerRootView className="flex-1">
      <KeyboardProvider>
        <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
          <Pages />
          <TaskSheet />
          <Snacks />
          <LockGate />
          <StatusBar style="auto" />
        </PersistQueryClientProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  )
}

function Pages() {
  const connected = useSyncExternalStore(servers.subscribe, () => servers.active() !== null)

  useTeamEvents()
  useOutboxDelivery()

  return (
    // Every screen is portrait; Remote overrides it.
    <Stack screenOptions={{ headerShown: false, orientation: 'portrait' }}>
      <Stack.Protected guard={connected}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="deck" options={cover} />
        {/* A pull to the right answers a message, so only the edge goes back. */}
        <Stack.Screen name="chat/[id]" options={{ fullScreenGestureEnabled: false }} />
        <Stack.Protected guard={__DEV__}>
          <Stack.Screen name="kit" />
        </Stack.Protected>
      </Stack.Protected>
      <Stack.Screen name="connect" options={cover} />
    </Stack>
  )
}

function Snacks() {
  const host = <SnackHost overTabs={TABS.includes(usePathname())} />

  // Also above a cover such as the Deck, and without keeping VoiceOver from the page below.
  return Platform.OS === 'ios' ? (
    <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>{host}</FullWindowOverlay>
  ) : (
    host
  )
}
