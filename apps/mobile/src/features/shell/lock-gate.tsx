import { useEffect, useRef, useState } from 'react'
import { AppState, Platform, useWindowDimensions, View } from 'react-native'
import { FullWindowOverlay } from 'react-native-screens'

import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { useInsets } from '../../kit/insets'
import { T } from '../../kit/text'
import { AWAY_MS, biometric, biometricName, lockOn, prove } from '../../system/lock'
import { PixelArt } from '../office/art'
import { rooms } from '../office/scene'

type State = 'open' | 'covered' | 'locked'

/**
 * The lock over the whole app. It covers what is on screen as soon as the app stops being in
 * front, so the app switcher shows nothing, and asks for the owner after a minute away.
 */
export function LockGate() {
  const [state, setState] = useState<State>(() => (lockOn() ? 'locked' : 'open'))
  const left = useRef<number | null>(null)
  const asking = useRef(false)

  function ask() {
    if (asking.current) return
    asking.current = true
    void prove()
      .catch(() => false)
      .then((owner) => {
        asking.current = false
        if (owner) setState('open')
      })
  }

  useEffect(() => {
    if (lockOn()) ask()
    const listener = AppState.addEventListener('change', (next) => {
      if (!lockOn()) return setState('open')
      if (next !== 'active') {
        // iOS is also `inactive` under a question such as Face ID; only `background` is leaving.
        if (next === 'background') left.current ??= Date.now()

        return setState((now) => (now === 'open' ? 'covered' : now))
      }
      const away = left.current === null ? 0 : Date.now() - left.current

      left.current = null
      setState((now) => (now === 'locked' || away >= AWAY_MS ? 'locked' : 'open'))
      if (away >= AWAY_MS) ask()
    })

    return () => listener.remove()
  }, [])
  if (state === 'open') return null
  const cover = <Cover locked={state === 'locked'} onUnlock={ask} />

  // Above sheets and covers too, which iOS draws over the app's own views.
  return Platform.OS === 'ios' ? <FullWindowOverlay>{cover}</FullWindowOverlay> : cover
}

function Cover({ locked, onUnlock }: { locked: boolean; onUnlock: () => void }) {
  const { width, height } = useWindowDimensions()
  const { bottom } = useInsets()
  const words = copy().gate
  const [name, setName] = useState('')

  useEffect(() => {
    void biometric().then((kind) => setName(kind ? biometricName(kind) : ''))
  }, [])

  return (
    <View className="absolute inset-0 bg-surface-canvas" accessibilityViewIsModal>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <PixelArt
          parts={rooms.study}
          width={width}
          height={height * 0.6}
          grid={[100, 100]}
          moving={false}
        />
        <View className="absolute inset-0 bg-[#0d0b16]/66" />
      </View>
      {locked && (
        <View style={{ paddingBottom: bottom + 10 }} className="flex-1 justify-end px-6">
          <T
            accessibilityRole="header"
            className="mb-7 text-[31px] font-semibold leading-[1.14] tracking-[-0.62px]"
          >
            {words.locked}
          </T>
          <BigButton onPress={onUnlock}>{name ? words.unlock(name) : words.unlockPlain}</BigButton>
        </View>
      )}
    </View>
  )
}
