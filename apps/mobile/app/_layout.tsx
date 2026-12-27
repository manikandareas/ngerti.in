import '../global.css'

import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { Stack, usePathname } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useEffect, useSyncExternalStore } from 'react'
import { Platform } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { KeyboardProvider } from 'react-native-keyboard-controller'
import { FullWindowOverlay } from 'react-native-screens'

import { useTeamEvents } from '../src/api/hooks'
import { persistOptions, queryClient } from '../src/api/queries'
import { servers } from '../src/api/servers'
import { forgetDrafts } from '../src/features/chat/composer'
import { useOutboxDelivery } from '../src/features/chat/use-chat'
import { DecisionProvider } from '../src/features/deck/use-decisions'
import { LockGate } from '../src/features/shell/lock-gate'
import { newTask } from '../src/features/talk/new-task'
import { TaskSheet } from '../src/features/talk/task-sheet'
import { SnackHost } from '../src/kit/snack'
import { restoreTheme } from '../src/kit/theme'
import { useNotifications } from '../src/system/use-notifications'

restoreTheme()

const TABS = ['/', '/chats', '/code', '/work']
const cover = { presentation: 'fullScreenModal' } as const
const stage = { statusBarStyle: 'light' } as const

export default function RootLayout() {
  const restored = useTeamEvents()

  return (
    <GestureHandlerRootView className="flex-1">
      <KeyboardProvider>
        <PersistQueryClientProvider
          client={queryClient}
          persistOptions={persistOptions}
          onSuccess={restored}
          onError={restored}
        >
          <DecisionProvider>
            <StatusBar style="auto" />
            <Pages />
            <TaskSheet />
            <Snacks />
            <LockGate />
          </DecisionProvider>
        </PersistQueryClientProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  )
}

function signedInServer() {
  const active = servers.active()

  return active && servers.signedIn(active.id) ? active.id : undefined
}

function Pages() {
  const connected = useSyncExternalStore(servers.subscribe, () => servers.active() !== null)
  const signedIn = useSyncExternalStore(servers.subscribe, signedInServer)

  useEffect(() => {
    const switchAccount = () => newTask.scope(signedInServer())
    const stop = servers.subscribe(switchAccount)
    const forget = servers.onRemove((id) => {
      forgetDrafts(id)
      newTask.forget(id)
    })

    switchAccount()

    return () => {
      stop()
      forget()
    }
  }, [])
  useNotifications()
  useOutboxDelivery()

  return (
    // Every screen is portrait; Remote overrides it.
    <Stack screenOptions={{ headerShown: false, orientation: 'portrait' }}>
      <Stack.Protected guard={connected}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="turn" />
      </Stack.Protected>
      {/* The tabs can offer sign-in. Remove every account detail from history on expiry. */}
      <Stack.Protected guard={!!signedIn}>
        <Stack.Screen name="account/index" />
        <Stack.Screen name="chats" />
        <Stack.Screen name="account/computers" />
        <Stack.Screen name="account/files" />
        <Stack.Screen name="account/logins" />
        <Stack.Screen name="account/market" />
        <Stack.Screen name="account/members" />
        <Stack.Screen name="account/memory" />
        <Stack.Screen name="account/notifications" />
        <Stack.Screen name="account/security" />
        <Stack.Screen name="account/usage" />
        <Stack.Screen name="bot/[id]" />
        <Stack.Screen name="bot/new" />
        <Stack.Screen name="search" />
        <Stack.Screen name="share" />
        <Stack.Screen name="talk" />
        <Stack.Screen name="deck" options={cover} />
        <Stack.Screen name="project/[id]" />
        <Stack.Screen name="review/[id]" options={stage} />
        <Stack.Screen name="terminal/[id]" options={stage} />
        <Stack.Screen name="remote" options={stage} />
        {/* A pull to the right answers a message, so only the edge goes back. */}
        <Stack.Screen name="chat/[id]" options={{ fullScreenGestureEnabled: false }} />
        <Stack.Protected guard={__DEV__}>
          <Stack.Screen name="kit" />
        </Stack.Protected>
      </Stack.Protected>
      <Stack.Screen name="connect" options={connected ? cover : undefined} />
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
