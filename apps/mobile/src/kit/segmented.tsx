import { View } from 'react-native'

import { Press } from './press'
import { T } from './text'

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
      className="mx-5 flex-row ios:rounded-[12px] ios:bg-surface-sunken ios:p-[3px] android:gap-2"
    >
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
            className={`min-h-[38px] items-center justify-center rounded-[10px] px-1 ios:flex-1 android:border android:px-4 ${
              on
                ? 'ios:bg-surface-raised ios:dark:bg-line-control ios:shadow-[0_1px_3px_rgba(0,0,0,0.12)] android:border-accent-primary android:bg-accent-primary'
                : 'android:border-line-control'
            }`}
          >
            <T
              numberOfLines={1}
              className={`text-[15px] font-medium ${on ? 'android:text-onattention' : 'text-secondary'}`}
            >
              {text}
            </T>
          </Press>
        )
      })}
    </View>
  )
}
