import { Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { ScopedTheme } from 'uniwind'

const themes = ['light', 'dark', 'stage'] as const

/** Technical check of the three themes; not a designed screen. */
export default function ThemeCheck() {
  const { top } = useSafeAreaInsets()

  return (
    <View className="flex-1 bg-surface-canvas px-4" style={{ paddingTop: top }}>
      {themes.map((theme) => (
        <ScopedTheme key={theme} theme={theme}>
          <View className="mt-4 rounded-2xl border border-line-control bg-surface-canvas p-4">
            <Text className="text-lg text-primary">{theme}</Text>
            <Text className="text-secondary">text-secondary</Text>
            <Text className="text-tertiary">text-tertiary</Text>
            <Text className="text-link">text-link</Text>
            <View className="mt-2 flex-row gap-2">
              <View className="size-8 rounded-full bg-accent-primary" />
              <View className="size-8 rounded-full bg-surface-sunken" />
              <View className="size-8 rounded-full bg-bubble-user" />
              <View className="size-8 rounded-full bg-avatar-sky" />
              <View className="size-8 rounded-full bg-status-success" />
            </View>
          </View>
        </ScopedTheme>
      ))}
    </View>
  )
}
