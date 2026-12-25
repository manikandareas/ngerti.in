import { Stack, useIsFocused, useNavigation } from 'expo-router'
import { useEffect } from 'react'

const light = { statusBarStyle: 'light' } as const

/**
 * White clock and battery over a dark page. Set on its native screen: on iOS that one decides, and
 * a `StatusBar` below it is not asked.
 */
export const LightStatusBar = () => <Stack.Screen options={light} />

// How much that is dark lies over the tabs now.
let dark = 0

/**
 * The same for something dark in a tab or over the tabs, for as long as it is there. A tab has no
 * native screen of its own: all of them share the one around them.
 */
export function LightTabStatusBar() {
  const navigation = useNavigation()
  const around = navigation.getState()?.type === 'stack' ? navigation : navigation.getParent()
  const focused = useIsFocused()

  useEffect(() => {
    if (!focused) return
    dark += 1
    around?.setOptions(light)

    return () => {
      dark -= 1
      if (!dark) around?.setOptions({ statusBarStyle: 'auto' })
    }
  }, [around, focused])

  return null
}
