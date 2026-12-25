// The steps of a reply, and for a Task the words that steer it.
import { Check, CircleAlert, CornerDownRight, ListPlus } from 'lucide-react-native'
import { useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { copy } from '../../copy'
import { BigButton } from '../../kit/buttons'
import { Icon } from '../../kit/icon'
import { Press } from '../../kit/press'
import { BottomSheet } from '../../kit/sheet'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'
import { Field } from '../connect/fields'

import { stepWords } from './activity'
import { stopRun } from './run-bar'

import type { Run, Step } from './types'

export function RunSheet({
  open,
  title,
  steps,
  run,
  onQueue,
  onSteer,
  onStop,
  onClose,
}: {
  open: boolean
  title: string
  steps: readonly Step[]
  /** Missing for a reply that has ended. */
  run?: Run
  /** Only where words can be kept for after this reply. */
  onQueue?: (text: string) => void
  onSteer?: (text: string) => Promise<void>
  onStop: () => Promise<void>
  onClose: () => void
}) {
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const words = copy().chat
  const said = text.trim()

  async function steer() {
    setSending(true)
    try {
      await onSteer?.(said)
      setText('')
      onClose()
    } catch {
      // The words stay in the field.
      snack.show({ text: words.steerFailed })
    } finally {
      setSending(false)
    }
  }

  return (
    <BottomSheet open={open} title={title} onClose={onClose}>
      <View className="px-6 pb-2">
        {steps.length === 0 && <T className="pb-6 text-secondary">{words.noSteps}</T>}
        <View className="gap-4 pb-6">
          {steps.map((step) => (
            <StepLine key={step.id} step={step} moving={run !== undefined && !run.asks} />
          ))}
        </View>
        {run && onQueue && (
          <>
            <Field
              label={words.steer}
              placeholder={words.steer}
              autoFocus={false}
              autoCapitalize="sentences"
              autoCorrect
              multiline
              editable={!sending}
              value={text}
              onChangeText={setText}
              className="mb-3 max-h-32 min-h-[52px] w-full rounded-[16px] bg-surface-sunken px-4 py-3.5 text-[17px] text-primary"
            />
            <View className="flex-row gap-2.5">
              <BigButton
                tone="quiet"
                icon={ListPlus}
                disabled={!said || sending}
                onPress={() => {
                  onQueue(said)
                  setText('')
                  onClose()
                }}
                className="flex-1 px-2"
              >
                {words.queue}
              </BigButton>
              {onSteer && (
                <BigButton
                  icon={CornerDownRight}
                  disabled={!said || sending}
                  onPress={() => void steer()}
                  className="flex-1 px-2"
                >
                  {words.steerNow}
                </BigButton>
              )}
            </View>
          </>
        )}
        {run?.canStop && (
          <Press
            onPress={() => {
              onClose()
              void stopRun(onStop)
            }}
            className="mt-2 min-h-[52px] items-center justify-center"
          >
            <T className="font-medium text-status-danger">{words.stopThis}</T>
          </Press>
        )}
      </View>
    </BottomSheet>
  )
}

function StepLine({ step, moving }: { step: Step; moving: boolean }) {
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
            of={state === 'failed' ? CircleAlert : Check}
            size={21}
            className={state === 'failed' ? 'text-status-attention' : 'text-status-success'}
          />
        )}
      </View>
      <View className="min-w-0 flex-1">
        <T className={`leading-snug ${state === 'running' ? '' : 'text-secondary'}`}>
          {stepWords(kind)}
        </T>
        {note && (
          <T numberOfLines={2} className="text-[15px] leading-snug text-tertiary">
            {note}
          </T>
        )}
      </View>
    </View>
  )
}
