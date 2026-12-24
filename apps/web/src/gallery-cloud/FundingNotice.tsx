import { AlertCircle, CircleCheck } from '../components/code/icons'
import { Button } from '../components/ui/button'

import { balance, format, reference } from './billing'
import { Reference } from './Shared'

import type { Demo } from './scenarios'

function QuotaAlert({ demo }: { demo: Demo }) {
  const { t, go, change, low, lowTime, paused } = demo
  const { credits, hours } = balance(demo)
  const percent = `${String(low)}%`
  const message = lowTime
    ? t(
        `${percent} waktu komputer terpakai. Tersisa ${hours}.`,
        `${percent} of computer time used. ${hours} left.`,
      )
    : t(
        `${percent} kredit AI terpakai. Tersisa ${credits} kredit.`,
        `${percent} of AI credits used. ${credits} credits left.`,
      )

  return (
    <div className="space-y-2 text-[13px]">
      <div className="space-y-2 rounded-xl bg-warning/10 p-3">
        <div className="flex items-start gap-2 font-medium text-warning" role="status">
          <AlertCircle className="mt-0.5 shrink-0" />
          <span>{message}</span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="text-secondary" role="status">
            {paused
              ? t('Routine laporan harian dijeda.', 'Daily sales Routine paused.')
              : t(
                  'Laporan harian · Besok, 09.00 WITA',
                  'Daily sales report · Tomorrow, 09:00 WITA',
                )}
          </span>
          <Button variant="secondary" size="sm" onClick={() => change({ paused: !paused })}>
            {paused ? t('Lanjutkan Routine', 'Resume Routine') : t('Jeda Routine', 'Pause Routine')}
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
        <span>{t('Simulasi', 'Simulate')}</span>
        <select
          value={lowTime ? 'time' : 'credits'}
          aria-label={t('Jenis kuota', 'Resource')}
          className="rounded-lg border border-line-control bg-surface-raised p-1.5 text-xs"
          onChange={(event) => change({ lowTime: event.target.value === 'time' })}
        >
          <option value="credits">{t('Kredit AI', 'AI credits')}</option>
          <option value="time">{t('Waktu komputer', 'Computer time')}</option>
        </select>
        {[80, 95].map((value) => (
          <Button
            size="sm"
            key={value}
            variant={low === value ? 'secondary' : 'ghost'}
            aria-pressed={low === value}
            onClick={() => change({ low: value })}
          >
            {value}%
          </Button>
        ))}
        <button
          type="button"
          className="cursor-pointer text-link hover:underline"
          onClick={() => {
            if (lowTime) go('time', { issue: 'time', bill: 'ready' })
            else if (paused) go('empty', { issue: 'empty', bill: 'ready' })
            else go('routine', { issue: 'routine', recovery: 'blocked' })
          }}
        >
          {t('Saat kuota habis', 'When depleted')}
        </button>
      </div>
    </div>
  )
}

export function FundingNotice({ demo }: { demo: Demo }) {
  const { t, go, change, bill, issue, settled } = demo
  const { held, empty, expired, time } = balance(demo)

  if (issue === 'low') return <QuotaAlert demo={demo} />
  if (held > 0)
    return (
      <div className="space-y-2 rounded-xl border border-line-control p-4 text-[13px] leading-5">
        <p className="font-medium">
          {format(t, held)} {t('kredit ditahan sementara', 'credits on hold')}
        </p>
        <p className="text-secondary">
          {t(
            'Sejak 10.24 WITA · Kredit ini belum terpotong. Sisa yang tidak digunakan akan kembali setelah biaya dikonfirmasi.',
            'Since 10:24 WITA · These credits haven’t been charged. Unused credits will return after confirmation.',
          )}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Reference t={t} code={reference} />
          {bill !== 'running' && (
            <Button variant="secondary" size="sm" onClick={() => change({ settled: true })}>
              {t('Cek status', 'Check status')}
            </Button>
          )}
        </div>
      </div>
    )
  if (settled)
    return (
      <p role="status" className="flex items-start gap-2 text-[13px] text-success">
        <CircleCheck className="shrink-0" />
        {t(
          'Penggunaan terkonfirmasi. Sisa kredit sudah dikembalikan.',
          'Usage confirmed. Unused credits have been released.',
        )}
      </p>
    )
  if (expired || empty || time === 0)
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-warning/10 p-3 text-[13px]">
        <span className="text-warning">
          {t('Routine laporan harian terdampak.', 'The daily sales Routine is affected.')}
        </span>
        <Button size="sm" variant="secondary" onClick={() => go(demo.returnTo)}>
          {t('Lihat penyebab', 'View reason')}
        </Button>
      </div>
    )

  return null
}
