import '../global.css'

import { Stack } from 'expo-router'

export default function RootLayout() {
  // Every screen is portrait; Remote overrides it.
  return <Stack screenOptions={{ headerShown: false, orientation: 'portrait' }} />
}
