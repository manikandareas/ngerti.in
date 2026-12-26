import { ArrowLeft, X } from 'lucide-react-native'
import { useEffect } from 'react'
import { AccessibilityInfo, ScrollView, View } from 'react-native'
import { KeyboardAvoidingView } from 'react-native-keyboard-controller'

import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Face } from '../../kit/face'
import { Icon } from '../../kit/icon'
import { useInsets } from '../../kit/insets'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'

import type { LucideIcon } from '../../kit/icon'
import type { ReactNode } from 'react'

export function Frame({
  hero,
  title,
  about,
  problem,
  onBack,
  onClose,
  actions,
  children,
}: {
  hero?: LucideIcon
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
      <View className="mx-4 mb-2 h-11 flex-row items-center gap-3">
        {onBack && (
          <IconButton
            className="rounded-full border border-line-control bg-surface-raised"
            icon={ArrowLeft}
            label={copy().common.back}
            onPress={onBack}
          />
        )}
        <T className="flex-1 text-[20px] font-semibold">Ngertiin</T>
        {onClose && (
          <IconButton
            className="rounded-full border border-line-control bg-surface-raised"
            icon={X}
            label={copy().common.close}
            onPress={onClose}
          />
        )}
      </View>
      <ScrollView
        className="flex-1"
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="grow px-5 pt-4"
        contentContainerStyle={{ paddingBottom: bottom + 10 }}
      >
        <View className="mb-5 size-[76px] items-center justify-center rounded-full bg-surface-sunken">
          {hero ? (
            <Icon of={hero} size={38} stroke={1.65} />
          ) : (
            <Face of={{ avatar: 'mochi', background: 'peach' }} size={76} />
          )}
        </View>
        <T
          accessibilityRole="header"
          className="text-[29px] font-semibold leading-[35px] tracking-[-0.8px]"
        >
          {title}
        </T>
        <T
          className={`mb-6 mt-2 text-[16px] leading-[23px] ${problem ? 'text-status-danger' : 'text-secondary'}`}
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
