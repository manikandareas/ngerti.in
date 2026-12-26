import { copy } from '../../copy'
import { haptics } from '../../kit/haptics'
import { snack } from '../../kit/snack'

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
