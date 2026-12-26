import { randomUUID } from 'node:crypto'

import { prepareProviderTurnDispatch } from '@/lib/agent/providers'
import { installTurnRunner } from '@/lib/agent/turn-runner'
import { managedSource } from '@/lib/managed-ai/connection'
import { managedOrigin } from '@/routes/agent/session-provider'

import { maintainLeases } from './inventory'

import type { Fleet } from './supplier'
import type { Member } from '@/lib/billing/records'
import type { TriggerRunParams } from '@/routes/agent/trigger-run-params'

// Substitute only the model/runtime loop. Session admission, participant
// checks, billing, the authored-message binding and usage leases stay real.
export function wire(member: Member, fleet: Fleet, duringTurn?: () => Promise<void>) {
  const received: string[] = []
  const errors: unknown[] = []

  async function execute(id: string, sessionId: string, trigger?: TriggerRunParams) {
    try {
      const provider = await managedSource(member.userId, member.teamId)

      if (!provider?.managed) throw new Error('Missing ready connection')
      const turn = await prepareProviderTurnDispatch({
        teamId: member.teamId,
        actorId: member.userId,
        connectionId: provider.connectionId,
        participants: trigger?.channelActors,
        runId: id,
        harness: 'pi',
        backendBaseUrl: 'https://backend.invalid',
        managedTurn: {
          sessionId,
          runtimeId: provider.managed.runtimeId,
          controller: new AbortController(),
          ...managedOrigin(member.userId, trigger),
        },
      })

      received.push(sessionId)
      await maintainLeases(fleet)
      await duringTurn?.()
      await turn.release()
      await maintainLeases(fleet)
    } catch (error) {
      errors.push(error)
      throw error
    }
  }
  installTurnRunner({
    async runAgentForTrigger(params) {
      await execute(randomUUID(), params.sessionId, params)

      return { status: 'completed', finishReason: 'stop' }
    },
    async launchQueuedChatTurn(task, message, release) {
      await execute(message.chat.streamId, task.sessionId)
      release()
    },
  })

  return { received, errors }
}
