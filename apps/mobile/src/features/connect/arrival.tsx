// The last two steps: is this you, and welcome.
import { ShieldCheck } from 'lucide-react-native'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import Animated, { useReducedMotion, ZoomIn } from 'react-native-reanimated'

import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Face } from '../../kit/face'
import { Switch } from '../../kit/switch'
import { T } from '../../kit/text'
import { biometric, biometricName, lockOn, setLock } from '../../system/lock'
import { faceFrom } from '../chat/bots'

import { Frame } from './frame'

import type { StepProps } from './steps'
import type { Biometric } from '../../system/lock'

export function Confirm({ state, problem }: StepProps) {
  const words = copy().connect
  const { name } = state.granted!.user

  return (
    <Frame
      hero={ShieldCheck}
      title={words.confirm.title(name)}
      about={words.confirm.about(state.host)}
      problem={problem}
      actions={
        <>
          <BigButton disabled={state.busy} onPress={() => void state.accept()}>
            {problem ? copy().common.retry : words.enter}
          </BigButton>
          <BigButton tone="quiet" disabled={state.busy} onPress={state.refuse}>
            {words.confirm.no}
          </BigButton>
        </>
      }
    >
      <Pop>
        <View
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="size-[90px] items-center justify-center rounded-full bg-avatar-sky"
        >
          <T allowFontScaling={false} className="text-[36px] font-semibold text-[#1a1820]">
            {Array.from(name)[0]?.toLocaleUpperCase()}
          </T>
        </View>
      </Pop>
    </Frame>
  )
}

export function Ready({ state, onDone }: StepProps & { onDone: () => void }) {
  const words = copy().connect.ready
  const { bots, computers } = state.welcome!
  const shown = bots.slice(0, 3)

  return (
    <Frame
      title={words.title}
      about={bots.length ? words.about(bots.length, computers) : words.empty}
      actions={
        <>
          <LockRow />
          <BigButton onPress={onDone}>{words.go}</BigButton>
        </>
      }
    >
      <Pop>
        <View className="flex-row items-center gap-3">
          {shown.map((bot) => (
            <View key={bot.id} className="w-[76px] items-center gap-2">
              <Face of={faceFrom(bot.id, bot.avatar, bot.background)} size={60} state="idle" />
              <T numberOfLines={1} className="text-[14px] font-medium">
                {bot.name}
              </T>
            </View>
          ))}
        </View>
      </Pop>
    </Frame>
  )
}

/** Only on a phone that already has a face or a finger set up. */
function LockRow() {
  const words = copy().lock
  const [kind, setKind] = useState<Biometric | null>(null)
  const [on, setOn] = useState(lockOn)

  useEffect(() => void biometric().then(setKind), [])
  if (!kind) return null
  const label = words.with(biometricName(kind))

  return (
    <View className="mb-1 min-h-[52px] flex-row items-center justify-between gap-3">
      <T className="shrink font-medium">{label}</T>
      <Switch label={label} on={on} onChange={(next) => void setLock(next).then(setOn)} />
    </View>
  )
}

function Pop({ children }: { children: React.ReactNode }) {
  const reduced = useReducedMotion()

  return (
    <Animated.View
      entering={
        reduced
          ? undefined
          : ZoomIn.springify()
              .damping(12)
              .withInitialValues({ transform: [{ scale: 0.85 }] })
      }
    >
      {children}
    </Animated.View>
  )
}
