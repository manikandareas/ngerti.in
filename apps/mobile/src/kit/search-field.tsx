import { Search } from 'lucide-react-native'
import { TextInput, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { Icon } from './icon'

export function SearchField({
  value,
  onChange,
  label,
  autoFocus = false,
  onSubmit,
}: {
  value: string
  onChange: (text: string) => void
  label: string
  autoFocus?: boolean
  onSubmit?: () => void
}) {
  const hint = useCSSVariable('--color-tertiary') as string

  return (
    <View className="mx-5 mb-2 min-h-[50px] flex-row items-center gap-3 rounded-[16px] bg-surface-sunken px-4">
      <Icon of={Search} size={20} className="text-tertiary" />
      <TextInput
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onSubmit}
        autoFocus={autoFocus}
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={hint}
        autoCapitalize="none"
        autoCorrect={false}
        clearButtonMode="while-editing"
        returnKeyType="search"
        className="flex-1 py-3 text-[17px] text-primary"
      />
    </View>
  )
}
