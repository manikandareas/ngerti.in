import { z } from 'zod'
import { db } from '@/lib/db'
import { sameCheckout } from './restore-checkpoint'
import type { ProjectScope } from './host'
import type { TaskCheckout } from './task-binding'
import type { RewindCheckpoint } from './rewind-checkpoint'

export const historyPreviewInput = z.discriminatedUnion('mode', [
  z
    .object({ mode: z.enum(['conversation', 'files']), messageId: z.string().min(1).max(200) })
    .strict(),
  z.object({ mode: z.enum(['fresh', 'restart']) }).strict(),
])
export const historyApplyInput = z.object({ operationId: z.string().uuid() }).strict()
type Mode = z.infer<typeof historyPreviewInput>['mode']
export type Operation = ProjectScope & {
  _id: string
  sessionId: string
  mode: Mode
  state: 'preview' | 'applying' | 'compensating' | 'recovery' | 'complete' | 'cancelled'
  checkout: TaskCheckout
  messageCount: number
  lastId?: string
  priorId?: string
  from: number
  turns: number
  checkpoints: RewindCheckpoint[]
  createdAt: Date
  changedAt?: Date
}
export const history = () => db().collection<Operation>('agent_project_history')

export async function rewindFinished(
  scope: ProjectScope,
  operationId: string,
  checkout: TaskCheckout,
) {
  const row = await history().findOne(
    {
      ...scope,
      _id: operationId,
      sessionId: checkout.sessionId,
      mode: 'files',
      state: { $in: ['complete', 'cancelled'] },
    },
    { projection: { checkout: 1 } },
  )

  return !!row && sameCheckout(row.checkout, checkout)
}
export const owner = (scope: ProjectScope, sessionId: string) => ({
  teamId: scope.teamId,
  userId: scope.ownerId,
  sessionId,
})
