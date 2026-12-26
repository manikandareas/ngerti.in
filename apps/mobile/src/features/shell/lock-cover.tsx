import { FullWindowOverlay } from 'react-native-screens'

import type { ReactNode } from 'react'

/** Above sheets and covers, which iOS draws over the app's own views. */
export function LockCover({ children }: { children: ReactNode }) {
  return <FullWindowOverlay>{children}</FullWindowOverlay>
}
