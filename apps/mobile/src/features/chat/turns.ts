import type { Message } from './transcript'
import type { RuntimeExecution } from '../../../../web/src/lib/runtimeExecution'

export type Turn = {
  streamId: string
  messages: Message[]
  ended: boolean
  runtime?: RuntimeExecution
}
