import { ChevronDown, Check, CircleAlert, CirclePause } from 'lucide-react-native'
import { ActivityIndicator, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { copy } from '../../copy'
import { Icon } from '../../kit/icon'
import { Press } from '../../kit/press'
import { T } from '../../kit/text'

import { stepWords } from './activity'

import type { Run, Step } from './types'

export function RunPreview({ run, onOpen }: { run: Run; onOpen: () => void }) {
  return (
    <Press onPress={onOpen} className="mx-[19px] mt-3 gap-2.5 rounded-2xl bg-surface-sunken p-4">
      <View className="flex-row items-center gap-1.5">
        <Icon of={ChevronDown} size={16} />
        <T className="shrink text-[15px] font-semibold">
          {copy().chat.activity} · {run.name}
        </T>
      </View>
      {run.steps.slice(-2).map((step) => (
        <StepLine key={step.id} step={step} moving={!run.asks} />
      ))}
    </Press>
  )
}

export function StepLine({ step, moving }: { step: Step; moving: boolean }) {
  const ink = useCSSVariable('--color-primary') as string
  const { kind, label, state } = step
  const note = label ?? (state === 'failed' ? copy().chat.stepFailed : undefined)

  return (
    <View accessible className="flex-row gap-3">
      <View className="mt-0.5 size-[21px] items-center justify-center">
        {state === 'running' && moving ? (
          <ActivityIndicator color={ink} />
        ) : (
          <Icon
            of={state === 'running' ? CirclePause : state === 'failed' ? CircleAlert : Check}
            size={21}
            className={state === 'done' ? 'text-status-success' : 'text-status-attention'}
          />
        )}
      </View>
      <View className="min-w-0 flex-1">
        <T className={`leading-snug ${state === 'running' ? '' : 'text-secondary'}`}>
          {stepWords(kind)}
        </T>
        {note && (
          <T numberOfLines={2} className="text-[14px] leading-snug text-tertiary">
            {note}
          </T>
        )}
      </View>
    </View>
  )
}
