import { View } from 'react-native'
import Animated, { useAnimatedStyle, useReducedMotion, withTiming } from 'react-native-reanimated'

import { EASE_OUT } from './motion'
import { Press } from './press'
import { T } from './text'

export function Selection({
  index,
  count,
  className,
}: {
  index: number
  count: number
  className: string
}) {
  const reduced = useReducedMotion()
  const style = useAnimatedStyle(() => ({
    transform: [
      {
        translateX: withTiming(`${index * 100}%`, {
          duration: reduced ? 0 : 180,
          easing: EASE_OUT,
        }),
      },
    ],
  }))

  if (index < 0) return null

  return (
    <View className="absolute inset-1" pointerEvents="none">
      <Animated.View
        className={`h-full rounded-full ${className}`}
        style={[{ width: `${100 / count}%` }, style]}
      />
    </View>
  )
}

export function Segmented<Key extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly (readonly [Key, string])[]
  value: Key
  onChange: (next: Key) => void
  label: string
}) {
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      className="mx-4 flex-row rounded-full bg-surface-sunken p-1"
    >
      <Selection
        index={options.findIndex(([key]) => key === value)}
        count={options.length}
        className="bg-surface-raised shadow-[0_1px_4px_rgba(0,0,0,0.14)]"
      />
      {options.map(([key, text]) => {
        const on = key === value

        return (
          <Press
            key={key}
            still
            haptic={!on}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(key)}
            hitSlop={{ top: 4, bottom: 4 }}
            className="min-h-[38px] items-center justify-center flex-1 rounded-full px-1"
          >
            <T
              numberOfLines={1}
              className={`text-[15px] font-medium ${on ? 'text-primary' : 'text-secondary'}`}
            >
              {text}
            </T>
          </Press>
        )
      })}
    </View>
  )
}
