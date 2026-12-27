import { useIsFocused, useRouter } from 'expo-router'
import { ArrowLeft } from 'lucide-react-native'
import { View } from 'react-native'

import { useConversations } from '../api/hooks'
import { copy } from '../copy'
import { clock, short } from '../copy/time'

import { IconButton } from './buttons'
import { useInsets } from './insets'
import { Press } from './press'
import { T } from './text'
import { useOnline } from './use-now'

import type { ReactNode } from 'react'

/** The bar of a pushed page. Both platforms use the same title hierarchy. */
export function NavBar({
  title,
  note,
  lead,
  right,
  onTitle,
  onBack,
  className = '',
}: {
  title: string
  note?: string
  /** A face in front of the words. */
  lead?: ReactNode
  right?: ReactNode
  onTitle?: () => void
  onBack?: () => void
  className?: string
}) {
  const router = useRouter()
  const { top } = useInsets()
  const words = (
    <View className="flex-row items-center gap-2.5">
      {lead}
      <View className={lead ? 'shrink' : 'flex-1'}>
        <T numberOfLines={1} className={`text-[20px] font-semibold tracking-[-0.4px]`}>
          {title}
        </T>
        {note && (
          <T numberOfLines={1} className={`text-[13px] text-tertiary`}>
            {note}
          </T>
        )}
      </View>
    </View>
  )

  return (
    <View
      style={{ paddingTop: top }}
      className={`kit-bar z-10 flex-row items-center gap-3 px-4 pb-2 ${className}`}
    >
      <View className={`flex-row`}>
        <IconButton
          className="bg-surface-raised border border-line-control"
          icon={ArrowLeft}
          label={copy().common.back}
          onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))}
        />
      </View>
      {onTitle ? (
        <Press onPress={onTitle} className="min-h-11 min-w-0 flex-1 justify-center">
          {words}
        </Press>
      ) : (
        <View accessibilityRole="header" className="min-w-0 flex-1">
          {words}
        </View>
      )}
      <View className={`flex-row justify-end`}>{right}</View>
    </View>
  )
}

/** A phone can be online even when its server cannot be reached. */
export function SyncNotice() {
  const online = useOnline()
  const list = useConversations({ enabled: useIsFocused() })

  if (online && !list.isError) return null
  const words = copy()
  const at = list.dataUpdatedAt
  const when = at && `${short(at)} ${clock(at)}`

  return (
    <View className="mx-4 mb-2 flex-row items-center gap-2 rounded-xl bg-surface-sunken px-3 py-2">
      <T accessibilityLiveRegion="polite" className="flex-1 text-[13px] text-secondary">
        {[
          online ? words.mobile.disconnected : words.chat.offline,
          when && words.mobile.synced(when),
        ]
          .filter(Boolean)
          .join(' · ')}
      </T>
      {online && (
        <Press still hitSlop={8} disabled={list.isFetching} onPress={() => void list.refetch()}>
          <T className="text-[13px] font-medium text-link">
            {list.isFetching ? words.common.loading : words.common.retry}
          </T>
        </Press>
      )}
    </View>
  )
}

export function TabHeader({
  title,
  left,
  children,
}: {
  title: string
  left?: ReactNode
  children?: ReactNode
}) {
  const { top } = useInsets()

  return (
    <>
      <View style={{ paddingTop: top }} className="flex-row items-center px-4 pb-3">
        <View className="w-11">{left}</View>
        <T
          accessibilityRole="header"
          numberOfLines={1}
          className="min-w-0 flex-1 text-center text-[20px] font-semibold tracking-[-0.4px]"
        >
          {title}
        </T>
        <View className="min-w-11 flex-row justify-end">{children}</View>
      </View>
      <SyncNotice />
    </>
  )
}
