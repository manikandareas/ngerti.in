export type TerminalEvent =
  | { type: 'ready'; label: string }
  | { type: 'output'; base64: string }
  | { type: 'gap' }
  | {
      type: 'ended'
      reason: 'exit' | 'expired' | 'busy' | 'error'
      code?: number
      message?: string
    }

type Frame = {
  type: string
  sequence?: number
  data?: string
  label?: string
  code?: number
  message?: string
}

/** Reads the server's frames. `sequence` goes into `after` when the app attaches again. */
export function createFrames(sequence = 0) {
  return {
    get sequence() {
      return sequence
    },
    read(raw: string): { event?: TerminalEvent; reply?: string } {
      const frame = JSON.parse(raw) as Frame

      switch (frame.type) {
        case 'ready':
          return { event: { type: 'ready', label: frame.label ?? '' } }
        case 'data': {
          const next = frame.sequence!
          const reply = JSON.stringify({ type: 'ack', sequence: next })

          // Replayed output is confirmed again and not shown again.
          if (next <= sequence) return { reply }
          sequence = next

          return { event: { type: 'output', base64: frame.data! }, reply }
        }
        case 'gap':
          return { event: { type: 'gap' } }
        case 'exit':
          return { event: { type: 'ended', reason: 'exit', code: frame.code ?? -1 } }
        case 'expired':
        case 'busy':
          return { event: { type: 'ended', reason: frame.type } }
        case 'error':
          return { event: { type: 'ended', reason: 'error', message: frame.message } }
        default:
          return {}
      }
    },
  }
}
