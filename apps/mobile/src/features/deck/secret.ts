import { randomUUID } from 'expo-crypto'

import { runTurn } from '../../api/turn'

import type { Decision } from './decisions'
import type { Api } from '../../api/client'

export type Secret = { name: string; value: string }

/** What a secret card asks for: one value, or the fields of one form. */
export function secretsOf({ request }: Decision): { name: string; label: string }[] {
  const { secretName, fields } = request ?? {}

  return fields ?? (secretName ? [{ name: secretName, label: secretName }] : [])
}

/**
 * Writes the values to files on the computer that asked, then tells the Bot where they are. Only
 * the places enter the conversation. Rejects when either did not happen; saving again is safe.
 */
export async function saveSecrets(api: Api, decision: Decision, secrets: Secret[]): Promise<void> {
  const { sessionId, teamId, request } = decision
  const at = `/agent/conversations/${encodeURIComponent(sessionId)}/secrets?teamId=${encodeURIComponent(teamId)}`
  const saved: { name: string; path: string }[] = []

  // One after another: a failure leaves the Bot told of nothing.
  for (const { name, value } of secrets) {
    const { path } = await api.send<{ path: string }>('POST', at, { name, value })

    saved.push({ name, path })
  }
  // The same words as web, which every client reads as a saved secret.
  const opening = `🔒 ${request!.secretName!} saved to `
  const text = request!.fields
    ? [
        `${opening}these files, one per field:`,
        ...saved.map(({ name, path }) => `${name}: ${path}`),
      ].join('\n')
    : `${opening}${saved[0].path}`
  const heard = new AbortController()
  // The first event says whether the server took it; the reply is the chat's to follow.
  const end = await runTurn({
    api,
    body: {
      id: sessionId,
      teamId,
      streamId: randomUUID(),
      decisionReplyTo: request!.id,
      messages: [{ id: randomUUID(), role: 'user', parts: [{ type: 'text', text }] }],
    },
    onEvent: ({ type }) => {
      if (type !== 'error') heard.abort()
    },
    signal: heard.signal,
  })

  if (end === 'failed' || end === 'out_of_sync') throw new Error('The Bot was not told.')
}
