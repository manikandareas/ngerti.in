import { Platform } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

const ios = Platform.OS === 'ios'

/** The space bars and gestures take. `tabs` is the height of the tab bar; `clear` is what a tab's
 * list keeps free below its last row, on Android also for the Talk button. */
export function useInsets() {
  const { top, bottom } = useSafeAreaInsets()
  const base = Math.max(bottom, 12)
  const tabs = base + (ios ? 70 : 82)

  return { top: ios ? top : top + 8, bottom: base, tabs, clear: tabs + (ios ? 12 : 76) }
}
