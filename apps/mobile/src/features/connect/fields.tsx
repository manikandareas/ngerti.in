import { TextInput, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { T } from '../../kit/text'

import type { TextInputProps } from 'react-native'

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const hint = useCSSVariable('--color-tertiary') as string

  return (
    <TextInput
      accessibilityLabel={label}
      autoFocus
      autoCapitalize="none"
      autoCorrect={false}
      placeholderTextColor={hint}
      className="min-h-[52px] w-full rounded-[16px] bg-surface-sunken px-4 text-[17px] text-primary"
      {...props}
    />
  )
}

const BOXES = [0, 1, 2, 3, 4, 5]

/** Six boxes drawn over one real field, so typing, pasting and autofill all work. */
export function CodeBoxes({
  label,
  value,
  onChange,
  onFull,
  disabled,
}: {
  label: string
  value: string
  onChange: (next: string) => void
  onFull: (code: string) => void
  disabled: boolean
}) {
  return (
    <View className="w-full max-w-[326px]">
      <View className="flex-row gap-2" importantForAccessibility="no-hide-descendants">
        {BOXES.map((i) => (
          <View
            key={i}
            accessibilityElementsHidden
            className={`h-[56px] flex-1 items-center justify-center rounded-[12px] border bg-surface-sunken ${
              i === value.length && !disabled ? 'border-line-focus' : 'border-surface-sunken'
            }`}
          >
            <T allowFontScaling={false} className="text-[23px] font-semibold tabular-nums">
              {value[i]}
            </T>
          </View>
        ))}
      </View>
      <TextInput
        accessibilityLabel={label}
        autoFocus
        editable={!disabled}
        value={value}
        onChangeText={(text) => {
          const digits = text.replaceAll(/\D/g, '').slice(0, BOXES.length)

          onChange(digits)
          if (digits.length === BOXES.length && digits !== value) onFull(digits)
        }}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        caretHidden
        className="absolute inset-0 text-transparent opacity-[0.02]"
      />
    </View>
  )
}
