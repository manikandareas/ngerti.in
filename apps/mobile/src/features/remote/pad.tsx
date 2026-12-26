import { View } from 'react-native'
import { GestureDetector, useManualGesture } from 'react-native-gesture-handler'
import Svg, { Circle, Defs, Pattern, Rect } from 'react-native-svg'

import { copy } from '../../copy'

import type { Point } from './trackpad'
import type { ReactNode } from 'react'
import type { GestureTouchEvent } from 'react-native-gesture-handler'

const STEP = 60
const SCROLL = 72
const one = (x: number, y: number): Point[] => [{ x, y }]
const two = (y: number): Point[] => [...one(0, y), ...one(40, y)]
/** The same without a gesture, for VoiceOver and Switch Control: where the fingers go. */
const ACTS = {
  activate: [one(0, 0)],
  right: [one(0, 0), two(0)],
  pointerUp: [one(0, 0), one(0, -STEP)],
  pointerDown: [one(0, 0), one(0, STEP)],
  pointerLeft: [one(0, 0), one(-STEP, 0)],
  pointerRight: [one(0, 0), one(STEP, 0)],
  // As everywhere on a phone, the page follows the fingers.
  scrollDown: [two(0), two(-SCROLL)],
  scrollUp: [two(0), two(SCROLL)],
}

type Act = keyof typeof ACTS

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
        accessibilityActions={(Object.keys(ACTS) as Act[]).map((name) => ({
          name,
          label: copy().remote.acts[name],
        }))}
        onAccessibilityAction={({ nativeEvent: { actionName } }) => {
          for (const fingers of [...ACTS[actionName as Act], []]) onTouch(fingers)
        }}
        className={
          !over && !enabled
            ? 'flex-1 items-center justify-center px-4'
            : over
              ? 'absolute inset-0 items-center justify-center'
              : 'mx-4 mt-3 flex-1 items-center justify-center overflow-hidden rounded-[20px] border border-line-control/60 bg-surface-sunken'
        }
      >
        {!over && enabled && (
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
