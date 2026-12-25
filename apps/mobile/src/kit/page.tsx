import { useState } from 'react'
import { RefreshControl, ScrollView, View } from 'react-native'

import { copy } from '../copy'

import { NavBar } from './bars'
import { BigButton } from './buttons'
import { useInsets } from './insets'
import { usePull } from './pull'
import { Empty, Failed, LoadingRows } from './state'
import { T } from './text'

import type { ReactNode } from 'react'

/** A pushed page that scrolls under its bar. */
export function Page({
  title,
  right,
  refresh,
  children,
}: {
  title: string
  right?: ReactNode
  refresh?: () => Promise<unknown>
  children: ReactNode
}) {
  const { bottom } = useInsets()
  const pull = usePull(refresh ?? (() => Promise.resolve()))

  return (
    <View className="flex-1 bg-surface-canvas">
      <NavBar title={title} right={right} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
        refreshControl={refresh && <RefreshControl {...pull} />}
        contentContainerStyle={{ paddingBottom: bottom + 24 }}
      >
        {children}
      </ScrollView>
    </View>
  )
}

/** Its children once they are read; until then what the page can honestly say. */
export function Ready({
  status,
  onRetry,
  children,
}: {
  status: 'loading' | 'ready' | 'failed' | 'denied'
  onRetry: () => void
  children: ReactNode
}) {
  if (status === 'loading') return <LoadingRows rows={5} />
  if (status === 'failed') return <Failed onRetry={onRetry} />
  if (status === 'denied') return <Empty>{copy().common.denied}</Empty>

  return <>{children}</>
}

export const Intro = ({ children }: { children: string }) => (
  <T className="px-5 pb-2 pt-2 leading-relaxed text-secondary">{children}</T>
)

/** The next part of a long list. */
export function More({ load }: { load: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false)

  return (
    <BigButton
      tone="quiet"
      disabled={busy}
      className="mx-5 mt-4"
      onPress={() => {
        setBusy(true)
        void load().finally(() => setBusy(false))
      }}
    >
      {busy ? copy().common.loading : copy().common.more}
    </BigButton>
  )
}
