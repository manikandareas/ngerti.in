import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { ProviderConnection, ProviderKind } from './types'
import type { Collection, ObjectId } from 'mongodb'

export type ProviderProxyUsageRecord = {
  _id?: ObjectId
  teamId: string
  actorId: string
  connectionId: string
  runId: string
  provider: ProviderKind
  model?: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  costUsd: number
  createdAt: Date
}

export const agentProviderUsage = (): Collection<ProviderProxyUsageRecord> =>
  db().collection<ProviderProxyUsageRecord>('agent_provider_usage')

export async function setupProviderUsageIndexes(): Promise<void> {
  const collection = agentProviderUsage()

  await collection.createIndex(
    { teamId: 1, connectionId: 1, createdAt: -1 },
    { name: 'agent_provider_usage_team_connection_created' },
  )
  await collection.createIndex(
    { teamId: 1, actorId: 1, createdAt: -1 },
    { name: 'agent_provider_usage_team_actor_created' },
  )
}

export type ProviderUsageStore = {
  countDailyRuns: (teamId: string, connectionId: string, since: Date) => Promise<number>
  sumMonthlySpendUsd: (teamId: string, connectionId: string, since: Date) => Promise<number>
  recordUsage: (entry: Omit<ProviderProxyUsageRecord, '_id' | 'createdAt'>) => Promise<void>
}

export const defaultProviderUsageStore: ProviderUsageStore = {
  async countDailyRuns(teamId, connectionId, since) {
    const runIds = await agentProviderUsage().distinct('runId', {
      teamId,
      connectionId,
      createdAt: { $gte: since },
    })

    return runIds.length
  },
  async sumMonthlySpendUsd(teamId, connectionId, since) {
    const rows = await agentProviderUsage()
      .aggregate<{ total: number }>([
        { $match: { teamId, connectionId, createdAt: { $gte: since } } },
        { $group: { _id: null, total: { $sum: '$costUsd' } } },
      ])
      .toArray()

    return rows[0]?.total ?? 0
  },
  async recordUsage(entry) {
    await agentProviderUsage().insertOne({
      ...entry,
      createdAt: new Date(),
    })
  },
}

/**
 * Enforces allowedModels (both token-level and live connection limits),
 * maxDailyRuns, and maxMonthlySpendUsd before forwarding an upstream API call.
 */
export async function enforceProviderProxyLimits(params: {
  connection: ProviderConnection
  tokenAllowedModels?: readonly string[]
  requestedModel?: string
  store?: ProviderUsageStore
  now?: Date
}): Promise<void> {
  const { connection, tokenAllowedModels, requestedModel } = params
  const store = params.store ?? defaultProviderUsageStore
  const now = params.now ?? new Date()

  const allowedModels = connection.limits?.allowedModels
  const effectiveAllowlists = [tokenAllowedModels, allowedModels].filter(
    (list): list is readonly string[] => Array.isArray(list) && list.length > 0,
  )

  if (requestedModel && effectiveAllowlists.length > 0) {
    const allowed = effectiveAllowlists.every((list) => list.includes(requestedModel))

    if (!allowed) {
      throw new AppError(
        403,
        'provider_model_not_allowed',
        `Model "${requestedModel}" is not allowed for provider connection "${connection.label}"`,
      )
    }
  }

  if (connection.limits?.maxDailyRuns !== undefined) {
    const dayStart = new Date(now.getTime() - 24 * 60 * 60 * 1000)
    const runs = await store.countDailyRuns(connection.teamId, connection.connectionId, dayStart)

    if (runs >= connection.limits.maxDailyRuns) {
      throw new AppError(
        429,
        'provider_daily_limit_reached',
        `Daily run limit (${connection.limits.maxDailyRuns}) reached for "${connection.label}"`,
      )
    }
  }

  if (connection.limits?.maxMonthlySpendUsd !== undefined) {
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
    const spend = await store.sumMonthlySpendUsd(
      connection.teamId,
      connection.connectionId,
      monthStart,
    )

    if (spend >= connection.limits.maxMonthlySpendUsd) {
      throw new AppError(
        429,
        'provider_monthly_spend_limit_reached',
        `Monthly spend cap ($${connection.limits.maxMonthlySpendUsd}) reached for "${connection.label}"`,
      )
    }
  }
}

export function extractUpstreamTokenUsage(payload: unknown): {
  model?: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  costUsd: number
} {
  if (!payload || typeof payload !== 'object') {
    return { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 }
  }
  const obj = payload as Record<string, unknown>
  const usage = (obj.usage && typeof obj.usage === 'object' ? obj.usage : {}) as Record<
    string,
    unknown
  >
  const num = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0
  const inputTokens = num(usage.prompt_tokens) || num(usage.input_tokens)
  const outputTokens = num(usage.completion_tokens) || num(usage.output_tokens)
  const totalTokens = num(usage.total_tokens) || inputTokens + outputTokens
  const costUsd =
    typeof usage.cost_usd === 'number' && Number.isFinite(usage.cost_usd) && usage.cost_usd >= 0
      ? usage.cost_usd
      : 0

  return {
    ...(typeof obj.model === 'string' && obj.model ? { model: obj.model } : {}),
    inputTokens,
    outputTokens,
    totalTokens,
    costUsd,
  }
}

type TokenUsage = ReturnType<typeof extractUpstreamTokenUsage>

/**
 * Passes an SSE body through untouched and reports the usage it carried once it ends
 * (or breaks off). Anthropic sends input on `message_start` and the running output on
 * `message_delta`; OpenAI sends it on the last chunk or `response.completed`. Each field's
 * largest value across events is the request's usage.
 */
export function meterEventStream(
  body: ReadableStream<Uint8Array>,
  onUsage: (usage: TokenUsage) => void,
): ReadableStream<Uint8Array> {
  const [client, meter] = body.tee()
  const usage: TokenUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 }
  const take = (line: string) => {
    if (!line.startsWith('data:')) return
    let event: Record<string, unknown>

    try {
      event = JSON.parse(line.slice(5)) as Record<string, unknown>
    } catch {
      return // `[DONE]` or a partial line
    }
    for (const source of [event, event.message, event.response]) {
      const found = extractUpstreamTokenUsage(source)

      usage.model ??= found.model
      usage.inputTokens = Math.max(usage.inputTokens, found.inputTokens)
      usage.outputTokens = Math.max(usage.outputTokens, found.outputTokens)
      usage.costUsd = Math.max(usage.costUsd, found.costUsd)
      usage.totalTokens = Math.max(
        usage.totalTokens,
        found.totalTokens,
        usage.inputTokens + usage.outputTokens,
      )
    }
  }

  void (async () => {
    const decoder = new TextDecoder()
    let pending = ''

    try {
      for await (const chunk of meter as unknown as AsyncIterable<Uint8Array>) {
        const lines = (pending + decoder.decode(chunk, { stream: true })).split('\n')

        pending = lines.pop() ?? ''
        lines.forEach((line) => take(line.trim()))
      }
      take(pending.trim())
    } catch {
      /* Upstream broke off: report what arrived. */
    } finally {
      onUsage(usage)
    }
  })()

  return client
}
