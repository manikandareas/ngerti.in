import { randomUUID } from 'node:crypto'

import { isCloud } from '@/lib/instance/cloud'

import { buildTriggerRunStamp } from './conversation-trigger-run'
import { systemSender } from './message-metadata'
import { TRIGGER_SENDER_PREFIX } from './trigger-missed-runs'

import type { AgentConversation } from './db/shared'
import type { AgentTrigger } from './trigger-db'

export async function heartbeatInput(input: {
  trigger: AgentTrigger
  teamId: string
  triggerId: string
  task: AgentConversation
  streamId: string
  stopped: () => boolean
  manual: boolean
}) {
  const { trigger, teamId, triggerId, task, streamId, stopped, manual } = input
  const messageId = randomUUID()
  const metadata = systemSender(
    `${TRIGGER_SENDER_PREFIX}${triggerId}`,
    trigger.name,
    `/teams/${teamId}/triggers/${triggerId}`,
  )
  const fire = buildTriggerRunStamp({
    triggerId,
    runKind: manual ? 'manual' : 'scheduled',
    fireId: streamId,
  })

  if (isCloud()) {
    const { awaitRoutineComputer } = await import('@/lib/cloud-compute/routine')

    await awaitRoutineComputer(
      {
        target: task,
        trigger,
        fire,
        messageId,
        metadata,
        renderedText: 'Routine check.',
        heartbeatStream: streamId,
      },
      stopped,
    )
  }

  return { messageId, metadata, fire }
}
