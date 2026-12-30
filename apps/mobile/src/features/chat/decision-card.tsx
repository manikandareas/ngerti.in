import { useRouter } from 'expo-router'
import { ChevronRight, CircleHelp, ShieldCheck } from 'lucide-react-native'
import { useState } from 'react'
import { View } from 'react-native'
import { KeyboardController } from 'react-native-keyboard-controller'

import { copy } from '../../copy'
import { Icon } from '../../kit/icon'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'
import { titleOf } from '../deck/title'

import { DocumentReader } from './document'

import type { Decision } from '../deck/decisions'

export function DecisionCard({ decision, home }: { decision: Decision; home: boolean }) {
  const router = useRouter()
  const [reading, setReading] = useState(false)
  const words = copy().chat
  const { source, permission, request, detail } = decision
  const title = titleOf(decision)
  const question = source === 'question'
  const icon = question ? CircleHelp : ShieldCheck
  const label =
    question &&
    request?.options?.some((option) =>
      /(?:^|\b(?:pukul|jam|at)\s+)(?:[01]?\d|2[0-3])[:.][0-5]\d(?:\s|$)/i.test(option),
    )
      ? words.pickTime
      : question && request?.options?.length
        ? words.pickAnswer
        : words.decide
  const preview =
    question && detail && /^#{1,3} (draf|draft)\b/i.test(detail) ? words.readDraft : words.details

  async function decide() {
    // A chat that is covered while its keyboard closes comes back scrolled away from the end.
    await KeyboardController.dismiss()
    router.push({ pathname: '/deck', params: { key: decision.key, origin: decision.originId } })
  }

  if (!home && question)
    return (
      <Press
        onPress={() => void decide()}
        className="mx-[19px] flex-row items-center gap-3 rounded-2xl bg-surface-sunken px-4 py-3"
      >
        <Icon of={icon} size={20} className="text-secondary" />
        <View className="min-w-0 flex-1 gap-0.5">
          <T className="font-medium leading-snug">{title}</T>
          <T className="text-[14px] text-tertiary">{words.decide}</T>
        </View>
        <Icon of={ChevronRight} size={17} className="text-tertiary" />
      </Press>
    )

  return (
    <View className="gap-2 px-[19px] py-2">
      <View className="flex-row items-center gap-2">
        <Icon of={icon} size={17} className="text-status-warning" />
        <T className="text-[13px] font-medium text-status-warning">{words.needsDecision}</T>
      </View>
      <T className="text-[18px] font-semibold leading-[25px] tracking-[-0.4px]">{title}</T>
      {permission?.command && (
        <T
          numberOfLines={4}
          className="rounded-xl bg-surface-sunken px-3 py-2 font-mono text-[13px] leading-[19px]"
        >
          {permission.command}
        </T>
      )}
      <View className="mt-1 flex-row flex-wrap gap-2.5">
        <Press
          onPress={() => void decide()}
          className="min-h-11 flex-row items-center gap-1 rounded-full bg-action-primary px-3.5"
        >
          <T className="shrink text-[14px] font-medium text-inverse">{label}</T>
          <Icon of={ChevronRight} size={16} className="text-inverse" />
        </Press>
        {question && !!detail && (
          <Press
            onPress={() => setReading(true)}
            className="min-h-11 justify-center rounded-full bg-surface-sunken px-4"
          >
            <T className="text-[14px] font-medium">{preview}</T>
          </Press>
        )}
      </View>
      {reading && question && !!detail && (
        <DocumentReader
          markdown
          title={preview}
          note={decision.bot.name}
          text={detail}
          action={label}
          onClose={() => setReading(false)}
          onAction={() => {
            setReading(false)
            void decide()
          }}
        />
      )}
    </View>
  )
}
