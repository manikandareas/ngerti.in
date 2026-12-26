import { usePreventScreenCapture } from 'expo-screen-capture'
import { Modal } from 'react-native'

import type { ReactNode } from 'react'

/** A native window also covers sheets and intercepts Back until the owner returns. */
export function LockCover({ children }: { children: ReactNode }) {
  usePreventScreenCapture('app-lock')

  return (
    <Modal
      visible
      animationType="none"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => {}}
    >
      {children}
    </Modal>
  )
}
