import { View } from 'react-native'

import { Press } from './press'
import { T } from './text'

import type { ReactNode } from 'react'

/** One of a few answers, large enough to read and to hit. */
export function Choice({
  on = false,
  title,
  note,
  end,
  role = 'radio',
  onPress,
}: {
  on?: boolean
  title: string
  note?: string
  end?: ReactNode
  role?: 'radio' | 'checkbox' | 'button'
  onPress: () => void
}) {
  return (
    <Press
      haptic
      accessibilityRole={role}
      accessibilityState={role === 'button' ? undefined : { checked: on }}
      onPress={onPress}
      className={`min-h-[52px] flex-row items-center gap-3 rounded-[16px] px-3.5 py-2.5 ${
        on ? 'border-2 border-accent-primary bg-accent-primary/14' : 'border border-line-control'
      }`}
    >
      <View className="min-w-0 flex-1">
        <T className="font-medium leading-snug">{title}</T>
        {note && <T className="text-[15px] leading-snug text-tertiary">{note}</T>}
      </View>
      {end}
    </Press>
  )
}
