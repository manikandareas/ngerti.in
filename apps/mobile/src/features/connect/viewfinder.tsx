import { CameraView } from 'expo-camera'
import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'

import type { ReactNode } from 'react'

const TRAVEL = 88

/** The camera in a frame. Without permission it holds what to do about that instead. */
export function Viewfinder({
  live,
  onCode,
  children,
}: {
  live: boolean
  onCode: (text: string) => void
  children?: ReactNode
}) {
  const reduced = useReducedMotion()
  const y = useSharedValue(0)
  const line = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() }] }))

  useEffect(() => {
    if (!live || reduced) return
    y.set(-TRAVEL)
    y.set(
      withRepeat(
        withTiming(TRAVEL, { duration: 1800, easing: Easing.inOut(Easing.ease) }),
        -1,
        true,
      ),
    )
  }, [live, reduced, y])

  return (
    <View className="size-[284px] overflow-hidden rounded-[40px] border border-line-control bg-surface-raised p-1.5">
      <View className="flex-1 items-center justify-center overflow-hidden rounded-[34px] bg-surface-sunken">
        {live ? (
          <>
            <CameraView
              style={{ position: 'absolute', inset: 0 }}
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onBarcodeScanned={({ data }) => onCode(data)}
            />
            <Animated.View
              pointerEvents="none"
              style={line}
              className="h-1 w-[220px] rounded-[2px] bg-accent-primary"
            />
          </>
        ) : (
          children
        )}
      </View>
    </View>
  )
}
