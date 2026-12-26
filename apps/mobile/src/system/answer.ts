import { alertData, matches } from './payload'

import type { PushScope } from './payload'

export type ResponseAction = {
  actionIdentifier: string
  userText?: string
  notification: { request: { content: unknown } }
}

export type AnswerResult = 'sent' | 'expired' | 'failed' | 'open-app'

/** Android only. Approval requires opening the matching card in the app. */
export async function answerFromNotification(
  response: ResponseAction,
  allowed: readonly PushScope[],
  send: typeof fetch,
): Promise<AnswerResult> {
  const data = alertData(response.notification.request)
  const decision = data?.decision
  const token = decision?.answerToken

  if (!token || !data || !decision || !allowed.some((scope) => matches(scope, data)))
    return 'open-app'
  const { actionIdentifier: action, userText } = response
  const text = userText?.trim()
  let body: { token: string; text: string } | { token: string; decision: 'rejected' }

  if (action === 'deny' && decision.kind === 'permission') body = { token, decision: 'rejected' }
  else if (action === 'reply' && decision.kind === 'question' && text && text.length <= 4000)
    body = { token, text }
  else return 'open-app'

  try {
    const result = await send(`${data.server}/push/answers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'omit',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })

    if (result.status === 410) return 'expired'
    if (result.status !== 200) return 'failed'
    const receipt = (await result.json()) as { ok?: boolean }

    return receipt.ok === true ? 'sent' : 'failed'
  } catch {
    // The response may have gone missing after the server spent the grant. Never replay.
    return 'failed'
  }
}
