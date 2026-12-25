import { haptics } from '../../kit/haptics'
import { snack } from '../../kit/snack'

/** Waits for a change and says how it went. `true` when the server took it. */
export async function say(
  change: Promise<unknown>,
  words: { done?: string; failed: string; undo?: () => void },
): Promise<boolean> {
  try {
    await change
  } catch {
    haptics.warning()
    snack.show({ text: words.failed })

    return false
  }
  haptics.success()
  if (words.done) snack.show({ text: words.done, undo: words.undo })

  return true
}
