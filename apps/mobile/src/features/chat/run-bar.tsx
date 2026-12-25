// Who is working in this chat now. It stays above the composer until the work ends.
import { Square } from 'lucide-react-native'
import { useState } from 'react'
import { ActivityIndicator, View } from 'react-native'
import { useCSSVariable } from 'uniwind'

import { copy } from '../../copy'
import { IconButton } from '../../kit/buttons'
import { Elapsed } from '../../kit/elapsed'
import { Face } from '../../kit/face'
import { haptics } from '../../kit/haptics'
import { Press } from '../../kit/press'
import { snack } from '../../kit/snack'
import { T } from '../../kit/text'

import { stepWords } from './activity'

import type { Run } from './types'

/** The words for what a run does now. */
export function doing({ asks, steps }: Run): string {
  const words = copy()

  if (asks) return words.chat.asks
  const step = steps.findLast(({ state }) => state === 'running')

  return stepWords(step?.kind ?? 'think')
}

/** Asks for a stop and says how it went. A Goal goes on, so the sentence says that too. */
export async function stopRun(stop: () => Promise<void>): Promise<void> {
  const words = copy().chat

  try {
    await stop()
    haptics.success()
    snack.show({ text: words.stopped })
  } catch {
    haptics.warning()
    snack.show({ text: words.stopFailed })
  }
}

export function RunBar({
  run,
  more,
  onOpen,
  onStop,
}: {
  run: Run
  /** How many others work in this group. */
  more: number
  onOpen: () => void
  onStop: () => Promise<void>
}) {
  const [stopping, setStopping] = useState(false)
  const spinner = useCSSVariable('--color-tertiary') as string
  const { name, face, steps, startedAt, canStop, asks } = run
  const words = copy().chat

  return (
    <View className="mx-3 mb-2 flex-row items-center rounded-[20px] bg-surface-raised pl-1.5 shadow-[0_2px_14px_rgba(0,0,0,0.1)]">
      <Press
        still
        onPress={onOpen}
        accessibilityLabel={`${name}, ${doing(run)}`}
        accessibilityHint={words.steps(steps.length)}
        className="min-h-[52px] min-w-0 flex-1 flex-row items-center gap-2.5"
      >
        <Face of={face} size={38} state={asks ? 'idle' : 'working'} />
        <View className="min-w-0 flex-1">
          <T numberOfLines={1} className="text-[15px] font-medium">
            {doing(run)}
          </T>
          <View className="flex-row gap-1.5">
            <T numberOfLines={1} className="shrink text-[13px] text-tertiary">
              {[name, more > 0 ? words.others(more) : steps.length > 0 && words.steps(steps.length)]
                .filter(Boolean)
                .join(', ')}
            </T>
            {startedAt !== undefined && (
              <Elapsed since={startedAt} className="text-[13px] text-tertiary" />
            )}
          </View>
        </View>
      </Press>
      {stopping ? (
        <View className="size-11 items-center justify-center">
          <ActivityIndicator color={spinner} />
        </View>
      ) : (
        canStop && (
          <IconButton
            icon={Square}
            label={words.stop}
            onPress={() => {
              setStopping(true)
              void stopRun(onStop).finally(() => setStopping(false))
            }}
          />
        )
      )}
    </View>
  )
}
