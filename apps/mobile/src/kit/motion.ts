import { Easing } from 'react-native-reanimated'

/** The one spring every sheet, page and snap-back shares. */
export const SPRING = { stiffness: 420, damping: 40 } as const
export const EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1)
/** What replaces a slide or a spring when the phone asks for less motion. */
export const FADE_MS = 120
