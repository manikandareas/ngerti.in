import { kindOf } from './activity'

import type { Part } from './transcript'
import type { Step } from './types'

const STATES = {
  'input-streaming': 'running',
  'input-available': 'running',
  'output-available': 'done',
  'output-error': 'failed',
} as const

/** The steps of one message, for a reply that has ended. */
export const stepsOf = (parts: readonly Part[]): Step[] =>
  parts.flatMap((part) =>
    part.type === 'tool'
      ? [
          {
            id: part.toolCallId,
            kind: kindOf(part.toolName),
            label: part.label,
            state: STATES[part.state],
          },
        ]
      : [],
  )
