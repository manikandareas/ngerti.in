import { ArrowLeft, X } from 'lucide-react-native'
import { useEffect } from 'react'
import { AccessibilityInfo, ScrollView, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'

import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'

import type { ReactNode } from 'react'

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
      <View className="mx-4 mb-2 h-11 flex-row items-center justify-between">
        {onBack ? (
          <IconButton
            className="rounded-full border border-line-control bg-surface-raised"
            icon={ArrowLeft}
            label={copy().common.back}
            onPress={onBack}
          />
        ) : (
          <View className="size-11" />
        )}
        <T className="text-[20px] font-semibold">Ngertiin</T>
        {onClose ? (
          <IconButton
            className="rounded-full border border-line-control bg-surface-raised"
            icon={X}
            label={copy().common.close}
            onPress={onClose}
          />
        ) : (
          <View className="size-11" />
        )}
      </View>
      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="grow px-6 pt-6"
        contentContainerStyle={{ paddingBottom: bottom + 10 }}
      >
        <T accessibilityRole="header" className="text-[27px] font-semibold tracking-tight">
          {title}
        </T>
        <T
          className={`mb-7 mt-2 leading-relaxed ${problem ? 'text-status-danger' : 'text-secondary'}`}
        >
          {problem ?? about}
        </T>
        <View className="items-center">{children}</View>
        <View className="mt-auto gap-2.5 pt-7">{actions}</View>
      </ScrollView>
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
