import { View } from 'react-native'
import { GestureDetector, useManualGesture } from 'react-native-gesture-handler'
import Svg, { Circle, Defs, Pattern, Rect } from 'react-native-svg'

import { copy } from '../../copy'

import type { Point } from './trackpad'
import type { ReactNode } from 'react'
import type { GestureTouchEvent } from 'react-native-gesture-handler'

/** The surface the fingers move on. Turned on its side, the phone's whole screen is the pad. */
export function Pad({
  enabled,
  over,
  onTouch,
  onCancel,
  children,
}: {
  enabled: boolean
  /** It lies over the picture instead of below it. */
  over: boolean
  onTouch: (touches: readonly Point[]) => void
  onCancel: () => void
  children: ReactNode
}) {
  const all = ({ allTouches }: GestureTouchEvent) => onTouch(allTouches)
  const gesture = useManualGesture({
    enabled,
    runOnJS: true,
    onTouchesDown: all,
    onTouchesMove: all,
    // The list still holds the fingers that left.
    onTouchesUp: ({ allTouches, changedTouches }) =>
      onTouch(allTouches.filter(({ id }) => !changedTouches.some((gone) => gone.id === id))),
    onTouchesCancel: onCancel,
  })

  return (
    <GestureDetector gesture={gesture}>
      <View
        accessible={enabled}
        accessibilityLabel={copy().remote.pad}
        accessibilityHint={copy().remote.hint}
        className={
          over
            ? 'absolute inset-0 items-center justify-center'
            : 'mx-3 mt-3 flex-1 items-center justify-center overflow-hidden rounded-[26px] bg-[#24222f]'
        }
      >
        {!over && (
          <Svg style={{ position: 'absolute' }} width="100%" height="100%">
            <Defs>
              <Pattern id="dots" width={20} height={20} patternUnits="userSpaceOnUse">
                <Circle cx={10} cy={10} r={1.2} fill="#fff" fillOpacity={0.13} />
              </Pattern>
            </Defs>
            <Rect width="100%" height="100%" fill="url(#dots)" />
          </Svg>
        )}
        {children}
      </View>
    </GestureDetector>
  )
}
