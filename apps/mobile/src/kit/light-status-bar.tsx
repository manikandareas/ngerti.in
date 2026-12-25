import { Stack, useIsFocused, useNavigation } from 'expo-router'
import { useEffect } from 'react'

const light = { statusBarStyle: 'light' } as const

/**
 * White clock and battery over a dark page. Set on its native screen: on iOS that one decides, and
 * a `StatusBar` below it is not asked.
 */
export const LightStatusBar = () => <Stack.Screen options={light} />

/** The same for a tab, which has no native screen of its own: all tabs share the one around them. */
export function LightTabStatusBar() {
  const around = useNavigation().getParent()
  const focused = useIsFocused()

  useEffect(() => {
    if (!focused) return
    around?.setOptions(light)

    return () => around?.setOptions({ statusBarStyle: 'auto' })
  }, [around, focused])

  return null
}
