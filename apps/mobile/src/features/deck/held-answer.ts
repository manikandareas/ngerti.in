import type { Choice, Decision } from './decisions'
import type { Server } from '../../api/servers'

export const HOLD_MS = 3_600
const HURRY_MS = 15_000

export type Answer = { key: string; decision: Decision; choice: Choice; server: Server }
export type HeldAnswer = ReturnType<typeof createHeldAnswer>

/** The server cannot take an answer back, so "Urungkan" works by not sending yet. */
export function createHeldAnswer(send: (answer: Answer) => Promise<void>, now = Date.now) {
  const waiting = new Map<string, { answer: Answer; timer: ReturnType<typeof setTimeout> }>()

  /** False when it already left. */
  const undo = (key: string): boolean => {
    clearTimeout(waiting.get(key)?.timer)

    return waiting.delete(key)
  }
  const release = (key: string) => {
    const held = waiting.get(key)

    undo(key)

    return held ? send(held.answer) : Promise.resolve()
  }

  return {
    hold(answer: Answer, expiresAt: number | undefined) {
      undo(answer.key)
      if (expiresAt !== undefined && expiresAt - now() < HURRY_MS) return void send(answer)
      waiting.set(answer.key, {
        answer,
        timer: setTimeout(() => void release(answer.key), HOLD_MS),
      })
    },
    undo,
    /** The app is leaving the screen; timers will not run. */
    flush: () => Promise.all([...waiting.keys()].map(release)),
  }
}
