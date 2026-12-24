import '@/routes/agent'

import { expect, test } from 'bun:test'

import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useAgentTranscript } from '@/lib/test/doubles/agent-transcript'
import { useChatPreviewTurn } from '@/lib/test/doubles/chat-preview-turn'
import { useClaudeCodePreviewRuntime } from '@/lib/test/doubles/claude-code-preview-runtime'
import { useDb } from '@/lib/test/doubles/db'
import { usePosthog } from '@/lib/test/doubles/posthog'

import type { TriggerRunParams } from './trigger-run-params'

useDb({
  db: () => ({
    collection: () => ({
      findOne: () => Promise.resolve(null),
      updateOne: () => Promise.resolve({ matchedCount: 1 }),
    }),
  }),
})
useAgentDb({ getConversationBySessionId: () => Promise.resolve(null) })
usePosthog({})

const events: string[] = []

useAgentTranscript({
  persistAcceptedConversationTurn: ({ sessionId }) => {
    events.push('store')
    if (sessionId === 'unavailable') return Promise.reject(new Error('Write failed'))

    return Promise.resolve({ isNew: true })
  },
})
useClaudeCodePreviewRuntime({
  resolveConversationChatRuntime: (_team, _previous, request) => ({
    runtime: 'claude-code',
    endpoint: { url: 'wss://runtime.invalid', authKey: 'fixture' },
    authorization: {
      binding: 'current',
      confirm: () => {
        events.push('confirm')
        if (request?.sessionId === 'revoked') return Promise.reject(new Error('Access changed'))

        return Promise.resolve()
      },
    },
  }),
})
useChatPreviewTurn({
  runClaudeCodePreviewChatTurn: ({ run }) => {
    events.push('prompt')
    run.done = true

    return Promise.resolve()
  },
})

const { runAgentForTrigger } = await import('./trigger-run')

function trigger(sessionId: string, guardedTurn?: TriggerRunParams['guardedTurn']) {
  events.length = 0

  return runAgentForTrigger({
    sessionId,
    userId: 'member',
    teamId: 'team',
    ngertiinToken: 'fixture',
    firstMessage: 'Check this',
    messages: [{ id: 'one', role: 'user', parts: [{ type: 'text', text: 'Check this' }] }],
    guardedTurn,
  })
}

test('a trigger stores its input and rechecks authorization before prompting', async () => {
  await trigger('ready')
  expect(events).toEqual(['store', 'confirm', 'prompt'])
})

test('a failed trigger write prevents the prompt', async () => {
  await expect(trigger('unavailable')).rejects.toThrow('Write failed')
  expect(events).toEqual(['store'])
})

test('revocation after the trigger write prevents the prompt', async () => {
  await expect(trigger('revoked')).rejects.toThrow('Access changed')
  expect(events).toEqual(['store', 'confirm'])
})

test('a heartbeat bypasses the user transcript but still runs both guards', async () => {
  await trigger('heartbeat', {
    kind: 'heartbeat',
    streamId: 'stream-1',
    beforePrompt: () => {
      events.push('guard')

      return Promise.resolve()
    },
  })
  expect(events).toEqual(['confirm', 'guard', 'prompt'])
})
