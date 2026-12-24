import Coins01Icon from '@hugeicons/core-free-icons/Coins01Icon'
import { HugeiconsIcon } from '@hugeicons/react'
import clsx from 'clsx'
import { useState } from 'react'

import { ArrowLeft, ChevronRight, Monitor } from '../components/code/icons'
import { Button } from '../components/ui/button'
import { SettingsTabs } from '../views/settings/shared'

import { Activity, Receipt } from './Activity'
import { balance, expiry, format, quotaLabel, team } from './billing'
import { FundingNotice } from './FundingNotice'

import type { Demo } from './scenarios'

function meters(demo: Demo) {
  const { t } = demo
  const { available, time, held, hours, credits } = balance(demo)

  return [
    {
      key: 'credits',
      label: t('Kredit AI', 'AI credits'),
      remaining: t('Sisa kredit AI', 'AI credits left'),
      icon: <HugeiconsIcon icon={Coins01Icon} size={17} />,
      value: credits,
      total: '150',
      fraction: available / 150,
      detail: held
        ? `${format(t, held)} ${t('kredit tertahan', 'credits on hold')}`
        : t('Tidak ada kredit tertahan', 'No credits on hold'),
    },
    {
      key: 'time',
      label: t('Waktu komputer', 'Computer time'),
      remaining: t('Sisa waktu komputer', 'Computer time left'),
      icon: <Monitor size={17} />,
      value: hours,
      total: t('60 jam', '60h'),
      fraction: time / (60 * 3600),
      detail: t('Waktu berhenti saat dijeda', 'No time used while paused'),
    },
  ] as const
}

type Meter = ReturnType<typeof meters>[number]

function Bar({ meter }: { meter: Meter }) {
  return (
    <div
      role="meter"
      aria-label={meter.label}
      aria-valuenow={Math.round(meter.fraction * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={`${meter.value} / ${meter.total}`}
      className="h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken"
    >
      <div
        className={clsx(
          'h-full rounded-full',
          meter.key === 'credits' ? 'bg-accent-primary' : 'bg-action-primary',
        )}
        style={{ width: `${String(meter.fraction * 100)}%` }}
      />
    </div>
  )
}

function Overview({ demo }: { demo: Demo }) {
  return (
    <>
      <div className="grid gap-3 @[530px]:grid-cols-2">
        {meters(demo).map((meter) => (
          <section
            key={meter.key}
            className="space-y-3 rounded-xl border border-line-control bg-surface-raised p-4"
          >
            <h2 className="flex items-center gap-2 text-[13px] font-medium text-secondary">
              {meter.icon}
              {meter.remaining}
            </h2>
            <p className="text-[25px] font-semibold leading-8 tracking-tight tabular-nums">
              {meter.value}{' '}
              <span className="text-[13px] font-normal tracking-normal text-secondary">
                / {meter.total}
              </span>
            </p>
            <Bar meter={meter} />
            <p className="text-xs text-secondary">{meter.detail}</p>
          </section>
        ))}
      </div>
      <Activity demo={demo} />
    </>
  )
}

function ByResource({ demo }: { demo: Demo }) {
  const { t } = demo
  const [selected, setSelected] = useState<'credits' | 'time'>('credits')
  const all = meters(demo)
  const meter = selected === 'credits' ? all[0] : all[1]
  const { available, held, time } = balance(demo)

  return (
    <>
      <div className="space-y-4">
        <SettingsTabs tabs={all} value={selected} onChange={setSelected} />
        <div className="flex flex-col items-center gap-5 @[455px]:flex-row @[455px]:gap-8">
          <div className="relative grid size-[150px] shrink-0 place-items-center">
            <svg
              viewBox="0 0 100 100"
              className="absolute inset-0 size-full -rotate-90"
              aria-hidden="true"
            >
              <circle
                cx="50"
                cy="50"
                r="43"
                fill="none"
                strokeWidth="7"
                stroke="currentColor"
                className="text-surface-sunken"
              />
              <circle
                cx="50"
                cy="50"
                r="43"
                fill="none"
                strokeWidth="7"
                stroke="currentColor"
                className="text-accent-primary"
                pathLength="100"
                strokeDasharray={`${String(meter.fraction * 100)} 100`}
              />
            </svg>
            <div className="text-center">
              <div
                className={clsx(
                  'font-semibold tabular-nums',
                  selected === 'time' ? 'text-[15px]' : 'text-[20px]',
                )}
              >
                {meter.value}
              </div>
              <div className="text-xs text-secondary">{t('tersedia', 'available')}</div>
            </div>
          </div>
          <div className="min-w-0 space-y-1.5 text-[13px] text-secondary">
            <p className="text-base font-medium text-main">
              {meter.label} · {meter.total}
            </p>
            <p>
              {t('Terpakai', 'Used')} ·{' '}
              {selected === 'credits'
                ? format(t, 150 - available - held)
                : quotaLabel(t, 60 * 3600 - time)}
            </p>
            <p>{meter.detail}</p>
            <p>
              {all[selected === 'time' ? 0 : 1].label} · {all[selected === 'time' ? 0 : 1].value}
            </p>
          </div>
        </div>
      </div>
      <Activity demo={demo} />
    </>
  )
}

function ActivityFirst({ demo }: { demo: Demo }) {
  return (
    <>
      <div className="grid gap-x-6 gap-y-3 @[470px]:grid-cols-2">
        {meters(demo).map((item) => (
          <div key={item.key} className="space-y-2">
            <p className="flex flex-wrap justify-between gap-1 text-xs text-secondary">
              <span>{item.remaining}</span>
              <strong className="font-medium tabular-nums text-main">
                {item.value} / {item.total}
              </strong>
            </p>
            <Bar meter={item} />
          </div>
        ))}
      </div>
      <Activity demo={demo} timeline />
    </>
  )
}

function planStatus(demo: Demo) {
  const { t, issue } = demo
  const { expired, empty, time } = balance(demo)
  let warning: string | undefined

  if (expired) warning = t('Paket telah berakhir', 'Plan expired')
  else if (empty) warning = t('Kredit AI habis', 'Out of AI credits')
  else if (!time) warning = t('Waktu komputer habis', 'Out of computer time')
  else if (issue === 'changed') warning = t('Perlu persetujuan', 'Consent required')
  else if (issue === 'offline') warning = t('Gangguan layanan', 'Service outage')

  return { expired, ready: !warning, status: warning ?? t('Siap digunakan', 'Ready to work') }
}

export function Plan({ demo }: { demo: Demo }) {
  const { t, variant, go, returnTo, screen, bill, issue } = demo
  const { status, ready, expired } = planStatus(demo)
  const View = { A: Overview, B: ByResource, C: ActivityFirst }[variant]

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-12 shrink-0 items-center gap-1 border-b border-line-control/60 px-3 text-[13px] text-secondary">
        <Button size="sm" variant="ghost" onClick={() => go(returnTo)}>
          <ArrowLeft />
          {t('Kembali', 'Back')}
        </Button>
        <span className="hidden @[460px]:inline">{t('Pengaturan', 'Settings')}</span>
        <ChevronRight size={13} />
        <span>{t('Komputer', 'Computers')}</span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[706px] space-y-6 px-4 pb-8 pt-6 @[490px]:px-8 @[490px]:pt-8">
          <header className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-[24px] font-medium leading-8 tracking-tight">
                {t('Paket & pemakaian', 'Plan & usage')}
              </h1>
              <span
                className={clsx(
                  'flex items-center gap-1.5 text-xs font-medium',
                  ready ? 'text-success' : 'text-warning',
                )}
              >
                <span className="size-1.5 rounded-full bg-current" />
                {status}
              </span>
            </div>
            <p className="text-[13px] leading-5 text-secondary">
              {team} · Personal ·{' '}
              {expired
                ? t('Berakhir 23 Des 2026', 'Expired Dec 23, 2026')
                : t('8 hari lagi', '8 days left')}
              <br />
              {!expired && (
                <>
                  {t('Berlaku hingga', 'Valid until')} {expiry(t)}
                </>
              )}
            </p>
          </header>
          <FundingNotice demo={demo} />
          <View demo={demo} />
          <details className="rounded-xl bg-surface-canvas p-4 text-[13px] text-secondary">
            <summary className="cursor-pointer font-medium text-main">
              {t('Komputer pribadi dan penyimpanan', 'Private Computer and storage')}
            </summary>
            <p className="mt-3">
              {bill === 'running' ? t('Aktif', 'Running') : t('Dijeda', 'Paused')} ·{' '}
              {format(t, 3.2)} GB / 20 GB
            </p>
            <p className="mt-1">
              {issue === 'expired'
                ? t(
                    'File disimpan hingga 30 Desember 2026.',
                    'Files retained until December 30, 2026.',
                  )
                : t(
                    'File disimpan hingga 8 Januari 2027. Tidak ada waktu yang terpakai saat komputer dijeda.',
                    'Files retained until January 8, 2027. A paused Computer uses no time.',
                  )}
            </p>
          </details>
        </div>
      </div>
      {screen === 'receipt' && <Receipt demo={demo} />}
    </div>
  )
}
