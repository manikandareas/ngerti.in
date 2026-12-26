import { useIsFocused } from 'expo-router'
import { StatusBar } from 'expo-status-bar'

/** Dark pages and overlays override the root bar only while they are in front. */
export function LightStatusBar() {
  return useIsFocused() ? <StatusBar style="light" /> : null
}
