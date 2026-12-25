import { useRouter } from 'expo-router'
import { ArrowLeft, ChevronLeft } from 'lucide-react-native'
import { Platform, View } from 'react-native'

import { copy } from '../copy'

import { IconButton } from './buttons'
import { useInsets } from './insets'
import { Press } from './press'
import { T } from './text'

import type { ReactNode } from 'react'

const ios = Platform.OS === 'ios'

/** The bar of a pushed page. iOS centres the title; Android leads with it. */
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
  const center = lead ? '' : 'ios:text-center'
  // Both ends as wide as each other keep the title centred, also beside two actions.
  const side = right && !lead ? 'ios:min-w-[88px]' : 'ios:min-w-11'
  const words = (
    <View className="flex-row items-center gap-2.5 ios:justify-center">
      {lead}
      <View className={lead ? 'shrink' : 'flex-1'}>
        <T
          numberOfLines={1}
          className={`ios:font-semibold android:text-[20px] android:font-medium ${center}`}
        >
          {title}
        </T>
        {note && (
          <T numberOfLines={1} className={`text-[13px] text-tertiary ${center}`}>
            {note}
          </T>
        )}
      </View>
    </View>
  )

  return (
    <View
      style={{ paddingTop: top }}
      className={`kit-bar z-10 flex-row items-center px-1.5 pb-1.5 ${className}`}
    >
      <View className={`flex-row ${side}`}>
        <IconButton
          icon={ios ? ChevronLeft : ArrowLeft}
          label={copy().common.back}
          onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))}
        />
      </View>
      {onTitle ? (
        <Press onPress={onTitle} className="min-h-11 min-w-0 flex-1 justify-center android:pl-1">
          {words}
        </Press>
      ) : (
        <View accessibilityRole="header" className="min-w-0 flex-1 android:pl-1">
          {words}
        </View>
      )}
      <View className={`flex-row justify-end ${side}`}>{right}</View>
    </View>
  )
}

/** A tab's own heading: large and at the left, with room for one or two actions. */
export function TabHeader({ title, children }: { title: string; children?: ReactNode }) {
  const { top } = useInsets()

  return (
    <View style={{ paddingTop: top }} className="flex-row items-center justify-between px-5 pb-2">
      <T
        accessibilityRole="header"
        className="shrink leading-[44px] ios:text-[32px] ios:font-bold ios:tracking-[-0.64px] android:text-[26px]"
      >
        {title}
      </T>
      <View className="-mr-2.5 flex-row">{children}</View>
    </View>
  )
}
