import { useState } from 'react'

import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  Check,
  CircleCheck,
  Play,
} from '../components/code/icons'
import { Scenery } from '../components/runtime/Scenery'
import { Button } from '../components/ui/button'

import { balance, expiry, team } from './billing'
import { Face, Pair, Reference, Sheet } from './Shared'

import type { Demo, Failure } from './scenarios'

export function FailurePanel({ demo, reason }: { demo: Demo; reason: Failure }) {
  const { t, go, task } = demo
  const { hours, credits } = balance(demo)
  const [checked, check] = useState(false)
  const action = () => go('account', { origin: reason })
  const back = task ? 'task' : 'chat'
  const entries = {
    empty: {
      title: t('Kredit AI sudah habis', 'AI credits used up'),
      body: t(
        `File kamu aman. Masih ada ${hours} waktu komputer hingga ${expiry(t)}. Pakai akun AI sendiri atau tunggu kuota baru dari tim.`,
        `Your files are safe. You have ${hours} of computer time left until ${expiry(t)}. Use your own AI account or wait for the team’s next allocation.`,
      ),
      button: t('Pilih akun lain', 'Choose another account'),
      action,
      code: 'NG-K8RC-7H2L',
    },
    time: {
      title: t('Waktu komputer sudah habis', 'No computer time left'),
      body: t(
        `Sisa ${credits} kredit AI. Komputer pribadi dijeda, termasuk Routine laporan harian. File tetap di Cloud. Kamu bisa memakai komputer dan akun AI sendiri.`,
        `You have ${credits} AI credits left. Your private Computer and daily sales Routine are paused. Your files stay in the Cloud. You can work on your own computer with your own AI account.`,
      ),
      button: t('Pilih komputer lain', 'Change computer'),
      action,
      code: 'NG-T3BZ-2DXL',
    },
    limit: {
      title: t('Batas 10 kredit per tugas tercapai', '10-credit run limit reached'),
      body: t(
        `Hasil sementara tersimpan. Terpakai 10 kredit. Sisa paketmu ${credits} kredit. Mulai permintaan yang lebih kecil untuk melanjutkan.`,
        `Partial results saved. You used 10 credits. Your plan has ${credits} credits left. Start a smaller request to continue.`,
      ),
      button: t('Siapkan permintaan baru', 'Draft a smaller request'),
      action: () =>
        go(back, {
          issue: null,
          bill: 'ready',
          draft: t('Buat ringkasan untuk minggu pertama saja.', 'Summarize the first week only.'),
          attached: true,
        }),
      code: 'NG-QP67-F2LR',
    },
    offline: {
      title: checked
        ? t('Layanan sudah pulih', 'Service restored')
        : t('Ngertiin AI belum tersedia', 'Ngertiin AI is unavailable'),
      body: checked
        ? t(
            'Draf masih tersimpan. Periksa kembali sebelum mengirim.',
            'Your draft is saved. Review it before sending.',
          )
        : t(
            'DeepSeek sedang mengalami gangguan. Draf tersimpan, pesan belum dikirim, dan kredit belum dipotong.',
            'DeepSeek is temporarily unavailable. Your draft is saved. Nothing was sent or charged.',
          ),
      button: checked ? t('Tinjau draf', 'Review draft') : t('Cek status', 'Check status'),
      action: () => {
        if (checked) go(back, { issue: null })
        else check(true)
      },
      code: 'NG-U6YT-N7V2',
    },
    changed: {
      title: t('Izin pemrosesan data berubah', 'Data processing notice updated'),
      body: t(
        'Tinjau ketentuan DeepSeek yang baru. Pesan dan Routine yang memakai Ngertiin AI menunggu persetujuanmu.',
        'Review the updated DeepSeek terms. Messages and Routines using Ngertiin AI are on hold until you agree.',
      ),
      button: t('Tinjau perubahan', 'Review changes'),
      action: () => go('notice', { origin: reason, sendOnConsent: false }),
      code: 'NG-2M9V-Y4FG',
    },
    expired: {
      title: t('Paket Personal berakhir', 'Personal plan expired'),
      body: t(
        'Masa aktif berakhir 23 Desember. Komputer dijeda dan file disimpan hingga 30 Desember 2026. Hubungi admin Studio Pagi untuk akses baru.',
        'Access ended on December 23. Your computer is paused and files are kept until December 30, 2026. Contact the Studio Pagi admin to restore access.',
      ),
      button: t('Gunakan komputer sendiri', 'Use my computer'),
      action,
      code: 'NG-6R7Y-F96H',
    },
  }
  const entry = entries[reason]

  return (
    <div
      role="status"
      className="space-y-2.5 rounded-xl border border-line-control bg-surface-raised p-4 text-[13px] leading-5"
    >
      <div className="flex items-start gap-2 font-medium text-main">
        {checked ? (
          <CircleCheck className="mt-0.5 shrink-0 text-success" />
        ) : (
          <AlertCircle className="mt-0.5 shrink-0 text-warning" />
        )}
        {entry.title}
      </div>
      <p className="text-secondary">{entry.body}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={entry.action}>
          {entry.button}
        </Button>
        {reason === 'offline' && !checked && (
          <Button variant="secondary" size="sm" onClick={action}>
            {t('Pilih akun lain', 'Change account')}
          </Button>
        )}
        {reason !== 'offline' && (
          <Button variant="ghost" size="sm" onClick={() => go('usage', { returnTo: reason })}>
            {t('Lihat pemakaian', 'View usage')}
          </Button>
        )}
      </div>
      <Reference t={t} code={entry.code} />
    </div>
  )
}

export function Routine({ demo }: { demo: Demo }) {
  const { t, go, recovery, change, name } = demo
  const [confirm, setConfirm] = useState(false)
  const blocked = recovery === 'blocked'
  const ready = recovery === 'ready'
  const resumed = recovery === 'resumed'
  const update = () => change({ recovery: 'ready' })
  const title = blocked
    ? t('Routine dijeda', 'Routine paused')
    : t('Kredit sudah tersedia', 'Credits available')

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="px-3 py-2">
        <Button
          size="sm"
          variant="ghost"
          onClick={() =>
            blocked
              ? go('empty', { issue: 'empty', bill: 'ready' })
              : go('chat', { issue: null, bill: 'ready' })
          }
        >
          <ArrowLeft />
          {t('Kembali ke chat', 'Back to chat')}
        </Button>
      </div>
      <div className="m-auto w-full max-w-[560px] space-y-5 px-5 py-6">
        <div className="flex items-center gap-2 text-xs font-medium text-secondary">
          <CalendarClock />
          {t('Kotak masuk', 'Inbox')} · {team} · 24 {t('Des', 'Dec')} 2026, 09.00 WITA
        </div>
        <div className="overflow-hidden rounded-2xl">
          <Scenery scene={blocked ? 'sleep' : 'done'} />
        </div>
        <h1 className="text-[24px] font-semibold tracking-tight">{title}</h1>
        <p className="text-sm leading-relaxed text-secondary">
          {blocked
            ? t(
                'Laporan penjualan harian terlewat karena kredit AI habis. Komputer tetap dijeda dan tidak ada biaya baru.',
                'The daily sales report was skipped because AI credits ran out. The computer stayed paused and there was no new charge.',
              )
            : t(
                'Jadwal yang terlewat tidak akan dijalankan otomatis. Pilih kapan Bot boleh mulai lagi.',
                'Missed runs won’t replay automatically. Choose when your Bot can work again.',
              )}
        </p>
        <div className="rounded-xl border border-line-control px-4 py-3">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <Face demo={demo} size={28} />
            <span className="break-words">
              {t('Laporan penjualan harian', 'Daily sales report')} · {name}
            </span>
          </div>
          <dl>
            <Pair label={t('Terakhir berhasil', 'Last successful')}>
              23 {t('Des', 'Dec')}, 09.00 WITA
            </Pair>
            <Pair label={t('Jadwal berikutnya', 'Next scheduled time')}>
              25 {t('Des', 'Dec')}, 09.00 WITA
            </Pair>
            <Pair label={t('Biaya', 'Payer')}>Ngertiin AI · {team}</Pair>
          </dl>
        </div>
        <div className="flex flex-wrap gap-2" role="status">
          {blocked && (
            <>
              <Button onClick={() => go('usage', { returnTo: 'routine' })}>
                {t('Lihat pemakaian', 'View usage')}
              </Button>
              <Button variant="secondary" onClick={update}>
                {t('Simulasikan kuota baru', 'Simulate new credits')}
              </Button>
            </>
          )}
          {ready && (
            <>
              <Button onClick={() => change({ recovery: 'resumed' })}>
                {t('Lanjut mulai jadwal berikutnya', 'Resume from next run')}
              </Button>
              <Button variant="secondary" onClick={() => setConfirm(true)}>
                <Play size={14} />
                {t('Jalankan sekali', 'Run once')}
              </Button>
            </>
          )}
          {!ready && !blocked && (
            <div className="flex gap-2 text-sm text-success">
              <Check className="shrink-0" />
              {resumed
                ? t('Routine aktif mulai 25 Desember.', 'Routine resumes on December 25.')
                : t(
                    'Satu proses masuk antrean. Jadwal tetap dijeda.',
                    'One run is queued. The schedule stays paused.',
                  )}
            </div>
          )}
        </div>
        <Reference t={t} code="NG-8QK2-PA6Z" />
      </div>
      {confirm && (
        <Sheet
          title={t('Jalankan sekali sekarang?', 'Run once now?')}
          close={() => setConfirm(false)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirm(false)}>
                {t('Batal', 'Cancel')}
              </Button>
              <Button
                onClick={() => {
                  setConfirm(false)
                  change({ recovery: 'once' })
                }}
              >
                {t('Jalankan sekali', 'Run once')}
              </Button>
            </>
          }
        >
          <p>
            {t(
              'Bot akan memakai waktu komputer dan maksimal 10 kredit AI Studio Pagi. Jadwal tetap dijeda.',
              'The Bot will use computer time and up to 10 AI credits from Studio Pagi. The schedule will stay paused.',
            )}
          </p>
        </Sheet>
      )}
    </div>
  )
}
