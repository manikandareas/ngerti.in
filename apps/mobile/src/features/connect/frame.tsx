import { ChevronLeft, X } from 'lucide-react-native'
import { useEffect } from 'react'
import { AccessibilityInfo, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'

import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'

import type { ReactNode } from 'react'

/** One step: something to do in the middle, what it is about below, and the way on under that. */
export function Frame({
  title,
  about,
  problem,
  onBack,
  onClose,
  actions,
  children,
}: {
  title: string
  about: string
  /** Takes the place of `about`, so nothing moves when something goes wrong. */
  problem?: string
  onBack?: () => void
  onClose?: () => void
  actions?: ReactNode
  children?: ReactNode
}) {
  const { top, bottom } = useInsets()

  useEffect(() => {
    if (problem) AccessibilityInfo.announceForAccessibility(problem)
  }, [problem])

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={{ paddingTop: top }}
      className="flex-1 bg-surface-canvas"
    >
      <View className="min-h-11 flex-row justify-between px-2">
        {onBack ? (
          <IconButton icon={ChevronLeft} label={copy().common.back} onPress={onBack} />
        ) : (
          <View />
        )}
        {onClose && <IconButton icon={X} label={copy().common.close} onPress={onClose} />}
      </View>
      <View className="min-h-0 flex-1 items-center justify-center px-6">{children}</View>
      <View style={{ paddingBottom: bottom + 10 }} className="px-6">
        <T
          accessibilityRole="header"
          className="text-[31px] font-semibold leading-[1.14] tracking-[-0.62px]"
        >
          {title}
        </T>
        <T
          className={`mb-7 mt-3 leading-relaxed ${problem ? 'text-status-danger' : 'text-secondary'}`}
        >
          {problem ?? about}
        </T>
        <View className="gap-2.5">{actions}</View>
      </View>
    </KeyboardAvoidingView>
  )
}

export function TextLink({ children, onPress }: { children: string; onPress: () => void }) {
  return (
    <Press onPress={onPress} className="min-h-11 items-center justify-center">
      <T className="font-medium text-link">{children}</T>
    </Press>
  )
}
