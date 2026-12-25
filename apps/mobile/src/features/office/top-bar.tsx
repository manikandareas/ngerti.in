import { ChevronDown, WifiOff } from 'lucide-react-native'
import { View } from 'react-native'

import { copy } from '../../copy'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'

import type { ReactNode } from 'react'

/** Floats over the room, so the room reaches the top edge of the screen. */
export function TopBar({
  server,
  online,
  onServer,
  children,
}: {
  server: string
  online: boolean
  onServer: () => void
  children?: ReactNode
}) {
  const { top } = useInsets()
  const words = copy().servers

  return (
    <View
      pointerEvents="box-none"
      style={{ paddingTop: top }}
      className="absolute inset-x-0 top-0 z-10 flex-row items-center gap-2 px-4"
    >
      <Press
        onPress={onServer}
        accessibilityLabel={`${server}, ${online ? words.connected : words.offline}. ${words.change}`}
        className="h-11 min-w-0 shrink flex-row items-center gap-2 rounded-full bg-surface-sheet pl-3.5 pr-3"
      >
        {online ? (
          <View className="size-2 rounded-full bg-status-success" />
        ) : (
          <Icon of={WifiOff} size={16} className="text-status-warning" />
        )}
        <T
          numberOfLines={1}
          maxFontSizeMultiplier={1.4}
          className="shrink text-[15px] font-semibold"
        >
          {server}
        </T>
        <Icon of={ChevronDown} size={16} className="text-tertiary" />
      </Press>
      <View className="flex-1" />
      {children}
    </View>
  )
}
