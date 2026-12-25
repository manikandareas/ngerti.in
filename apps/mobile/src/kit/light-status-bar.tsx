import { useIsFocused } from 'expo-router'
import { StatusBar } from 'expo-status-bar'

/** White clock and battery over a dark page, only while that page is in front. */
export const LightStatusBar = () => (useIsFocused() ? <StatusBar style="light" /> : null)
