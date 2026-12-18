import { t } from '../../i18n'

import {
  OTHERS_PRIVATE,
  formatChange,
  formatTokens,
  formatUsd,
  usageGroupLabel,
} from './tokenUsagePresentation'
import { providerName } from './usageSeries'

import type { TokenUsageLine } from './tokenUsagePresentation'
import type { UsagePoint } from './usageSeries'
import type { UsageDimension } from '../../types/usage'

const COLUMNS = 'grid-cols-[minmax(0,1fr)_repeat(6,minmax(4.5rem,auto))]'
const amount = 'text-right font-mono'

const heading = (label: string) => (
  <span role="columnheader" className="text-right">
    {label}
  </span>
)

/** One line per group, its share of the range and its change since the period before; a
 *  group's name opens it, when `onOpen` is given. */
export function UsageTable({
  lines,
  total,
  cost,
  comparison,
  group,
  onOpen,
}: {
  lines: TokenUsageLine[]
  total: number
  cost: boolean
  comparison: boolean
  group: UsageDimension
  onOpen?: (line: TokenUsageLine) => void
}) {
  return (
    <div role="table" aria-label={t('Token usage by group')} className="mt-3 min-w-[40rem] text-xs">
      <div
        role="row"
        className={`grid ${COLUMNS} gap-3 border-b border-line-control/60 pb-2 text-tertiary`}
      >
        <span role="columnheader">{usageGroupLabel(group)}</span>
        {heading(cost ? t('Est. cost') : t('Tokens'))}
        {heading(t('Share'))}
        {heading(t('Token change'))}
        {heading(t('Input'))}
        {heading(t('Output'))}
        {heading(cost ? t('Tokens') : t('Est. cost'))}
      </div>
      {lines.map((line) => {
        const dollars = line.costUsd === undefined ? '—' : formatUsd(line.costUsd)
        const tokens = formatTokens(line.totalTokens)
        const metric = cost ? line.costUsd : line.totalTokens
        const missing =
          line.costUsd === undefined ? t('Some of its models have no list price') : undefined

        return (
          <div
            key={line.key}
            role="row"
            className={`grid ${COLUMNS} gap-3 border-b border-line-control/30 py-2 text-main`}
          >
            <span role="cell" className="min-w-0 truncate" title={line.label}>
              {onOpen && line.key && line.key !== OTHERS_PRIVATE ? (
                <button
                  type="button"
                  onClick={() => onOpen(line)}
                  className="max-w-full truncate text-left underline-offset-2 hover:underline"
                >
                  {line.label}
                </button>
              ) : (
                line.label
              )}
            </span>
            <span role="cell" className={amount} title={cost ? missing : undefined}>
              {cost ? dollars : tokens}
            </span>
            <span role="cell" className={amount}>
              {total > 0 && metric !== undefined
                ? `${String(Math.round((metric / total) * 100))}%`
                : '—'}
            </span>
            <span role="cell" className={amount}>
              {comparison ? formatChange(line) : '—'}
            </span>
            <span role="cell" className={amount}>
              {formatTokens(line.inputTokens)}
            </span>
            <span role="cell" className={amount}>
              {formatTokens(line.outputTokens)}
            </span>
            <span role="cell" className={amount} title={cost ? undefined : missing}>
              {cost ? tokens : dollars}
            </span>
          </div>
        )
      })}
    </div>
  )
}

export function UsageTimeTable({
  points,
  providers,
  timeLabel,
  format,
}: {
  points: UsagePoint[]
  providers: string[]
  timeLabel: string
  format: (amount: number) => string
}) {
  return (
    <table className="mt-3 w-full whitespace-nowrap text-right text-xs">
      <thead className="text-tertiary">
        <tr>
          <th className="py-2 text-left font-normal">{timeLabel}</th>
          {providers.map((key) => (
            <th key={key} className="pl-4 font-normal">
              {providerName(key)}
            </th>
          ))}
          <th className="pl-4 font-normal">{t('Total')}</th>
        </tr>
      </thead>
      <tbody>
        {points
          .slice()
          .reverse()
          .map((point) => {
            const numbers = [...point.values.values()].filter((v): v is number => v !== null)

            return (
              <tr key={point.at} className="border-t border-line-control/50">
                <td className="py-2 text-left">{point.label}</td>
                {providers.map((key) => {
                  const n = point.values.get(key)

                  return <td key={key}>{n == null ? '—' : format(n)}</td>
                })}
                <td>{numbers.length ? format(numbers.reduce((a, b) => a + b, 0)) : '—'}</td>
              </tr>
            )
          })}
      </tbody>
    </table>
  )
}
