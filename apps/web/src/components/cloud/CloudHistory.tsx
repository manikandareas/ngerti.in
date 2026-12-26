import { Check, ChevronRight, Copy, Download, Monitor, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { cloudActivity, useCloudActivity } from '../../api/cloud'
import { t } from '../../i18n'
import { Modal } from '../Modal'
import { Button } from '../ui/button'

import { Detail } from './CloudNotice'
import { creditAmount, dateTime, duration, number, sourceName, units } from './format'

import type { CloudEntry, CloudSummary } from '../../api/cloud'

export function SupportCode({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
    } catch {
      setManual(true)
    }
  }

  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-1">
      <code className="select-all text-xs">{value}</code>
      <Button
        size="icon-sm"
        variant="ghost"
        title={t('Copy support reference')}
        aria-label={t('Copy support reference')}
        onClick={() => void copy()}
      >
        {copied ? <Check /> : <Copy />}
      </Button>
      <span role="status" className={manual ? 'text-xs' : 'sr-only'}>
        {copied && t('Copied')}
        {!copied && manual && t('Select the reference to copy it.')}
      </span>
    </span>
  )
}

const status = (row: CloudEntry) => {
  if (row.state === 'lost' || row.state === 'released') return t('Released')
  if (row.state === 'pending') return t('Pending confirmation')
  if (row.state !== 'settled') return t('On hold')

  return row.reversed ? t('Adjusted') : t('Confirmed')
}

function Receipt({ row, team, close }: { row: CloudEntry; team: string; close: () => void }) {
  const amount = (n: number) => units(row.unit, n, true)

  return (
    <Modal open onClose={close} width={440} title={t('Usage details')}>
      <div className="space-y-3 text-[13px] leading-5">
        <p className="text-secondary">
          {sourceName(row.source)} · {dateTime(row.at)}
        </p>
        <dl className="rounded-xl bg-surface-sunken px-3 py-2">
          <Detail label={t('Paid by')}>{team}</Detail>
          <Detail label={t('Status')}>{status(row)}</Detail>
          {row.model && <Detail label={t('Model')}>{row.model}</Detail>}
          {row.seconds !== null && (
            <Detail label={t('Measured time')}>{duration(row.seconds)}</Detail>
          )}
          <Detail label={t('Reserved')}>{amount(row.reserved)}</Detail>
          <Detail label={t('Charged')}>{row.charged === null ? '—' : amount(row.charged)}</Detail>
          <Detail label={t('Released')}>{amount(row.released)}</Detail>
          {row.reversed > 0 && <Detail label={t('Reversed')}>{amount(row.reversed)}</Detail>}
        </dl>
        {row.usage && (
          <dl>
            <Detail label={t('Cached input tokens')}>{number(row.usage.cached)}</Detail>
            <Detail label={t('Uncached input tokens')}>{number(row.usage.uncached)}</Detail>
            <Detail label={t('Output tokens')}>{number(row.usage.output)}</Detail>
          </dl>
        )}
        {row.ref && (
          <dl>
            <Detail label={t('Support reference')}>
              <SupportCode value={row.ref} />
            </Detail>
          </dl>
        )}
        {row.pendingUntil && row.state === 'pending' && (
          <p className="text-secondary">
            {t('Unconfirmed funds will be released by {date}.', {
              date: dateTime(row.pendingUntil),
            })}
          </p>
        )}
        {row.confirmedAt && (
          <p className="text-secondary">
            {t('Confirmed {date}', { date: dateTime(row.confirmedAt) })}
          </p>
        )}
      </div>
    </Modal>
  )
}

export function CloudHistory({
  teamId,
  summary,
  team,
}: {
  teamId: string
  summary: CloudSummary
  team: string
}) {
  const period = summary.period
  const query = useCloudActivity(teamId, period?.id, summary.asOf)
  const { refetch } = query
  const stamp = summary.meters
    .map(({ unit, held, posted, spent }) => [unit, held, posted, spent].join('/'))
    .join(',')
  const previous = useRef({ period: period?.id, stamp })

  useEffect(() => {
    const before = previous.current

    previous.current = { period: period?.id, stamp }
    if (period?.id && period.id === before.period && stamp !== before.stamp) void refetch()
  }, [period?.id, refetch, stamp])
  const [detail, setDetail] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const entries = query.data?.pages.flatMap((page) => page.entries) ?? []
  const selected = entries.find((row) => row.id === detail)

  async function download() {
    if (!period || busy) return
    setBusy(true)
    setFailed(false)
    try {
      // Only server-defined enums, ISO dates, numeric amounts and safe references.
      const lines = [
        'at,source,status,unit,reserved,charged,released,reversed,measured_seconds,reference,confirmed_at,net_ai_credits',
      ]
      let cursor: string | undefined

      do {
        const page = await cloudActivity(teamId, period.id, cursor)

        for (const row of page.entries) {
          const net =
            row.unit === 'ai_nano_usd' && row.charged !== null
              ? creditAmount(row.charged - row.reversed).toFixed(7)
              : ''

          lines.push(
            [
              row.at,
              row.source,
              row.state,
              row.unit,
              row.reserved,
              row.charged,
              row.released,
              row.reversed,
              row.seconds,
              row.ref,
              row.confirmedAt,
              net,
            ].join(','),
          )
        }
        cursor = page.next ?? undefined
      } while (cursor)
      const url = URL.createObjectURL(
        new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
      )
      const link = document.createElement('a')

      link.href = url
      link.download = `ngertiin-usage-${period.start.slice(0, 10)}.csv`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  if (!period) return null

  return (
    <section className="space-y-2">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t('Recent activity')}</h2>
        {entries.length > 0 && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void download()}>
            <Download size={14} />
            {t('Export CSV')}
          </Button>
        )}
      </header>
      {query.isError && (
        <Button variant="ghost" onClick={() => void query.refetch()}>
          {t('Retry loading usage')}
        </Button>
      )}
      {query.isLoading && <p role="status">{t('Loading…')}</p>}
      {query.isSuccess && !entries.length && (
        <p className="rounded-xl bg-surface-sunken p-4 text-[13px] text-secondary">
          {t('Your measured time and AI activity will appear here.')}
        </p>
      )}
      <div className="divide-y divide-line-control/60">
        {entries.map((row) => (
          <button
            className="flex w-full min-w-0 items-center gap-3 rounded-lg px-1 py-3 text-left hover:bg-state-hover"
            key={row.id}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true })
              setDetail(row.id)
            }}
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-surface-sunken text-secondary">
              {row.unit === 'ai_nano_usd' ? <Sparkles size={15} /> : <Monitor size={15} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium">{sourceName(row.source)}</span>
              <span className="block text-xs text-secondary">{dateTime(row.at)}</span>
            </span>
            <span className="max-w-[45%] text-right text-[13px] font-medium tabular-nums">
              {units(row.unit, row.charged === null ? row.reserved : row.charged - row.reversed)}
              <span className="block text-xs font-normal text-secondary">{status(row)}</span>
            </span>
            <ChevronRight size={14} className="shrink-0 text-secondary" />
          </button>
        ))}
      </div>
      {query.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          disabled={query.isFetching}
          onClick={() => void query.fetchNextPage()}
        >
          {t('Show more')}
        </Button>
      )}
      {failed && (
        <p role="alert" className="text-xs">
          {t('Could not load activity. Try again.')}
        </p>
      )}
      {selected && <Receipt row={selected} team={team} close={() => setDetail(undefined)} />}
    </section>
  )
}
