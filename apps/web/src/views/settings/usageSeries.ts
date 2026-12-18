import { t } from '../../i18n/index.ts'
import { AGENT_PROVIDER } from '../../types/runtime.ts'

import type { AgentProvider } from '../../types/runtime.ts'
import type { TeamUsageRow } from '../../types/usage'

export function providerName(key: string) {
  return Object.hasOwn(AGENT_PROVIDER, key)
    ? AGENT_PROVIDER[key as AgentProvider].label
    : key || t('Not recorded')
}

export function providerColor(key: string) {
  switch (key) {
    case 'codex':
      return 'rgb(var(--color-text-secondary))'
    case 'claude-code':
      return 'rgb(var(--color-data-1))'
    case 'antigravity':
      return '#4585dc'
    case 'opencode':
      return '#9470cb'
    case 'pi':
      return '#b88a36'
    case 'muse-code':
      return '#338f92'
    default:
      return 'rgb(var(--color-status-success))'
  }
}

export type UsagePoint = {
  at: number
  label: string
  values: Map<string, number | null>
}

const price = (row: TeamUsageRow) => row.priced?.total ?? row.costUsd

export function usageSeries(
  rows: TeamUsageRow[],
  span: { from: string; to: string },
  hourly: boolean,
  cost: boolean,
) {
  const partial = rows.some((row) => row.costUsd === undefined)
  const priced = rows.some((row) => price(row) !== undefined)

  const totals = new Map<string, { tokens: number; cost?: number }>()
  const timeline = new Map<number, UsagePoint>()
  const start = new Date(span.from)
  const label = new Intl.DateTimeFormat(
    undefined,
    hourly ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' },
  )

  for (
    let i = 0;
    i < (hourly ? 24 : Math.round((Date.parse(span.to) - start.getTime()) / 86400000));
    i++
  ) {
    const at = hourly
      ? start.getTime() + i * 3600000
      : new Date(start.getFullYear(), start.getMonth(), start.getDate() + i).getTime()

    timeline.set(at, { at, label: label.format(at), values: new Map() })
  }
  let tokens = 0,
    estimate = 0,
    input = 0,
    read = 0,
    write = 0,
    output = 0,
    savings = 0
  const parts = [0, 0, 0, 0]

  for (const row of rows) {
    const key = row.keys.provider ?? ''
    const entry = totals.get(key) ?? { tokens: 0 }
    const amount = price(row)

    entry.tokens += row.totalTokens
    if (amount !== undefined) entry.cost = (entry.cost ?? 0) + amount
    totals.set(key, entry)
    timeline
      .get(Date.parse(row.keys.time ?? ''))
      ?.values.set(key, cost ? (amount ?? null) : row.totalTokens)
    tokens += row.totalTokens
    estimate += amount ?? 0
    input += Math.max(0, row.inputTokens - row.cachedInputTokens - row.cacheWriteTokens)
    read += row.cachedInputTokens
    write += row.cacheWriteTokens
    output += row.outputTokens
    if (row.priced) {
      savings += row.priced.savings
      parts[0] += row.priced.read
      parts[1] += row.priced.input
      parts[2] += row.priced.write
      parts[3] += row.priced.output
    }
  }
  const points = [...timeline.values()]
  const value = (entry: { cost?: number; tokens: number }) => (cost ? entry.cost : entry.tokens)
  const providers = [...totals].sort((a, b) => (value(b[1]) ?? -1) - (value(a[1]) ?? -1))
  const total = cost ? estimate : tokens

  return {
    partial,
    priced,
    points,
    providers,
    total,
    tokens,
    read,
    input,
    write,
    output,
    savings,
    parts,
  }
}
