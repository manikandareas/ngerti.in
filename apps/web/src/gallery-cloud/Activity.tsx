import Download01Icon from '@hugeicons/core-free-icons/Download01Icon'
import { HugeiconsIcon } from '@hugeicons/react'
import { useState } from 'react'

import { ChevronRight, CircleCheck } from '../components/code/icons'
import { Button } from '../components/ui/button'
import { SettingsCard } from '../views/settings/shared'

import { rows, time } from './activityRows'
import { accountName, computerName, format, team } from './billing'
import { Pair, Reference, Sheet } from './Shared'

import type { Demo } from './scenarios'

export function Activity({ demo, timeline = false }: { demo: Demo; timeline?: boolean }) {
  const { t, go, screen } = demo
  const [filter, setFilter] = useState('all')
  const all = rows(demo)
  const items = all.filter((row) => filter === 'all' || row.kind === filter)
  const csv = [
    [
      'Date',
      'Time (WITA)',
      'Source',
      'AI credits',
      'Pending credits',
      'Computer seconds',
      'Reference',
    ],
    ...items.map((item) => [
      item.date,
      item.at,
      item.kind,
      item.charged,
      item.held,
      item.seconds,
      item.code,
    ]),
  ]
    .map((line) => line.join(','))
    .join('\n')
  const download = t('Ekspor CSV', 'Export CSV')
  const list = items.map((row) => (
    <button
      type="button"
      key={row.id}
      className="flex w-full min-w-0 cursor-pointer items-center gap-2 px-3 py-3 text-left hover:bg-state-hover @[460px]:gap-3 @[460px]:px-4"
      onClick={() => go('receipt', { record: row.id, receiptFrom: screen })}
    >
      <span className="hidden size-8 shrink-0 place-items-center rounded-full bg-surface-sunken text-secondary @[410px]:grid">
        <row.icon />
      </span>
      <span className="min-w-0 grow space-y-1">
        <span className="block break-words text-[13px] font-medium leading-[18px]">
          {row.title}
        </span>
        <span className="block text-xs text-secondary">
          {row.kind} · {row.date}, {row.at}
        </span>
      </span>
      <span className="shrink-0 space-y-1 text-right text-xs tabular-nums">
        <span className="block text-[13px] font-medium">
          {row.held > 0 ? (
            <span className="text-warning">{t('Tertahan', 'On hold')}</span>
          ) : (
            <>
              {row.charged > 0 && row.charged < 0.01 ? t('<0,01', '<0.01') : format(t, row.charged)}{' '}
              {t('kredit', 'credits')}
            </>
          )}
        </span>
        <span className="block text-secondary">{time(t, row.seconds)}</span>
      </span>
      <ChevronRight className="shrink-0 text-tertiary" size={14} />
    </button>
  ))

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-[15px] font-medium">
          {t('Aktivitas terakhir', 'Recent activity')}
        </h2>
        <select
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          aria-label={t('Filter aktivitas', 'Filter activity')}
          className="cursor-pointer rounded-lg border border-line-control bg-surface-raised py-1.5 pl-2 pr-1 text-xs text-secondary"
        >
          <option value="all">{t('Semua', 'All')}</option>
          {[...new Set(all.map((row) => row.kind))].map((kind) => (
            <option key={kind}>{kind}</option>
          ))}
        </select>
        <a
          className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-secondary hover:bg-state-hover hover:text-main"
          href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`}
          download="Studio-Pagi-usage.csv"
          title={download}
          aria-label={download}
        >
          <HugeiconsIcon icon={Download01Icon} size={16} />
          <span className="hidden @[485px]:inline">{download}</span>
        </a>
      </div>
      {timeline ? (
        <div className="divide-y divide-line-control border-y border-line-control">{list}</div>
      ) : (
        <SettingsCard>{list}</SettingsCard>
      )}
    </section>
  )
}

function Calculation({ demo, confirmed }: { demo: Demo; confirmed: boolean }) {
  const { t, bill } = demo

  return (
    <details>
      <summary className="cursor-pointer font-medium text-main">
        {t('Model dan perhitungan', 'Model and calculation')}
      </summary>
      <p className="mt-2">DeepSeek Flash · {t('Tarif kredit v1', 'Credit tariff v1')}</p>
      {confirmed && bill !== 'limit' && (
        <p>
          {bill === 'stopped'
            ? t(
                '4.000 token input baru · 0 token output',
                '4,000 uncached input tokens · 0 output tokens',
              )
            : t(
                '10.000 token input baru × 0,00003 + 1.000 token output × 0,00012 = 0,42 kredit.',
                '10,000 uncached input tokens × 0.00003 + 1,000 output tokens × 0.00012 = 0.42 credits.',
              )}
        </p>
      )}
    </details>
  )
}

export function Receipt({ demo }: { demo: Demo }) {
  const { t, go, record, receiptFrom, change, bill } = demo
  const history = rows(demo)
  const row = history.find((item) => item.id === record) ?? history[0]
  const pending = row.held > 0
  const ai = row.account === 'cloud'
  const payer = ai ? team : t('Pribadi', 'Personal')
  const label = t('kredit', 'credits')
  const close = () => go(receiptFrom)

  return (
    <Sheet
      title={t('Rincian pemakaian', 'Usage details')}
      close={close}
      footer={
        <>
          {pending && bill !== 'running' && (
            <Button variant="secondary" onClick={() => change({ settled: true })}>
              {t('Cek status', 'Check status')}
            </Button>
          )}
          <Button onClick={close}>{t('Selesai', 'Done')}</Button>
        </>
      }
    >
      <div>
        <h3 className="break-words text-[15px] font-medium text-main">{row.title}</h3>
        <p>
          {row.kind} · {row.date} 2026, {row.at} WITA
        </p>
      </div>
      <div className="rounded-xl bg-surface-sunken px-4 py-3">
        <div role="status" className="mb-1 flex items-center gap-2 text-xs font-medium">
          {pending ? (
            <span className="text-warning">
              {t('Menunggu konfirmasi', 'Awaiting confirmation')}
            </span>
          ) : (
            <>
              <CircleCheck size={15} className="text-success" />
              {t('Pemakaian tercatat', 'Usage posted')}
            </>
          )}
        </div>
        <dl>
          <Pair label={t('Waktu komputer', 'Computer time')}>{time(t, row.seconds)}</Pair>
          {ai && (
            <>
              <Pair label={t('Ditahan di awal', 'Initial hold')}>
                {format(t, row.reserved)} {label}
              </Pair>
              {!pending && (
                <Pair label={t('Dikembalikan', 'Released')}>
                  {format(t, row.reserved - row.charged)} {label}
                </Pair>
              )}
            </>
          )}
          <Pair label={t('Kredit AI terpakai', 'AI credits used')}>
            {pending ? t('Belum final', 'Pending') : format(t, row.charged)}
          </Pair>
        </dl>
      </div>
      {pending && (
        <p>
          {t(
            'Kredit yang ditahan belum menjadi biaya. Kami akan memeriksa penggunaan akhir tanpa mengulangi tugas.',
            'A hold is not a final charge. We’ll verify the final usage without repeating the job.',
          )}
        </p>
      )}
      <dl>
        <Pair label={t('Akun AI', 'AI account')}>
          {row.id === 3 ? '—' : accountName(t, row.account)}
        </Pair>
        <Pair label={t('Pembayar AI', 'AI payer')}>{row.id === 3 ? '—' : payer}</Pair>
        <Pair label={t('Komputer', 'Computer')}>{computerName(t, row.account)}</Pair>
        {row.account !== 'local' && <Pair label={t('Pembayar waktu', 'Time payer')}>{team}</Pair>}
      </dl>
      {ai && <Calculation demo={demo} confirmed={!pending && row.id === 0} />}
      <Reference t={t} code={row.code} />
    </Sheet>
  )
}
