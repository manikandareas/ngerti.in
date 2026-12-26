export type PushScope = { server: string; accountId: string; teamId: string }

export type PushData = PushScope & {
  sessionId: string
  decision?: {
    id: string
    kind: 'permission' | 'question'
    expiresAt?: string
    answerToken?: string
  }
}

export const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

export const identifier = (value: unknown): value is string =>
  typeof value === 'string' && /^[\w:.-]{1,160}$/.test(value) && value !== '.' && value !== '..'

/** APNs fields, Expo's mapped content and the raw FCM data envelope. */
export function envelope(content: unknown) {
  if (!record(content)) return null
  // APNs keeps custom fields beside aps. Expo can leave content.data empty.
  const trigger = record(content.trigger) ? content.trigger : null

  if (trigger && record(trigger.payload) && trigger.payload.server) return trigger.payload
  const source = record(content.content) ? content.content : content
  const data = record(source.data) ? source.data : source
  const nested = data.dataString ?? data.body

  if (data.server || typeof nested !== 'string' || data.kind) return data
  try {
    const row: unknown = JSON.parse(nested)

    return record(row) ? row : null
  } catch {
    return null
  }
}

/** A payload never supplies the destination on its own. */
export function matches(data: PushScope, scope: PushScope) {
  return (
    scope.server === data.server &&
    scope.accountId === data.accountId &&
    scope.teamId === data.teamId
  )
}

export function alertData(content: unknown): PushData | null {
  const data = envelope(content)

  if (!data || data.kind === 'badge' || data.kind === 'activity') return null
  const { server, accountId, teamId, sessionId, decision } = data

  if (
    typeof server !== 'string' ||
    !identifier(accountId) ||
    !identifier(teamId) ||
    !identifier(sessionId)
  )
    return null
  const plain = { server, accountId, teamId, sessionId }

  if (decision == null) return plain
  if (!record(decision)) return null
  const { id, kind, expiresAt, answerToken } = decision

  if (!identifier(id) || (kind !== 'question' && kind !== 'permission')) return null

  return {
    ...plain,
    decision: {
      id,
      kind,
      ...(typeof expiresAt === 'string' ? { expiresAt } : {}),
      ...(typeof answerToken === 'string' && /^[\w-]{1,200}$/.test(answerToken)
        ? { answerToken }
        : {}),
    },
  }
}
