import Download01Icon from '@hugeicons/core-free-icons/Download01Icon'
import { HugeiconsIcon } from '@hugeicons/react'

import { ArrowRight, ChevronRight, CircleCheck, File } from '../components/code/icons'
import { Button } from '../components/ui/button'

import { balance, format } from './billing'
import { demoFile, suggestions } from './scenarios'
import { Face } from './Shared'

import type { Demo } from './scenarios'

function SampleResponse({ demo }: { demo: Demo }) {
  const { t, sentFile, sent } = demo

  if (!sentFile) {
    const en = suggestions((_id, text) => text)
    const id = suggestions((text) => text)

    if (sent === en[1] || sent === id[1])
      return (
        <p>
          {t(
            'Mulai dari tiga hal minggu ini. Selesaikan laporan penjualan, cek stok produk terlaris, lalu sepakati target tim untuk minggu depan.',
            'Start with three priorities this week. Finish the sales report, check stock for top sellers and agree on next week’s team target.',
          )}
        </p>
      )
    if (sent === en[2] || sent === id[2])
      return (
        <p>
          {t(
            'Agenda Senin, 30 menit. Tinjau hasil minggu lalu selama 5 menit, bahas kendala selama 15 menit, lalu bagi tugas dan tetapkan tenggat selama 10 menit.',
            'Monday agenda, 30 minutes. Review last week’s results for 5 minutes, discuss blockers for 15 and assign owners and deadlines for 10.',
          )}
        </p>
      )

    return (
      <p>
        {t(
          'Ini contoh balasan dari Bot. Pilih contoh CSV di chat pertama untuk mencoba hasil yang bisa diunduh.',
          'This is an example Bot reply. Choose the CSV prompt in the first chat to try a downloadable result.',
        )}
      </p>
    )
  }
  const csv = 'Week,Sales_IDR\n1,5400000\n2,6100000\n3,5800000\n4,7500000\nTotal,24800000\n'

  return (
    <>
      <p>
        {t(
          'Total penjualan November mencapai Rp24,8 juta. Minggu keempat paling tinggi dengan Rp7,5 juta, naik 29% dari minggu sebelumnya.',
          'November sales totaled IDR 24.8 million. Week four had the highest sales at IDR 7.5 million, up 29% from the previous week.',
        )}
      </p>
      <a
        href={`data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`}
        download="Laporan-November.csv"
        className="flex w-full max-w-[350px] items-center gap-3 rounded-xl border border-line-control bg-surface-raised p-3 text-main hover:bg-state-hover"
      >
        <File className="shrink-0 text-success" size={20} />
        <span className="min-w-0 grow">
          <span className="block truncate text-sm font-medium">Laporan-November.csv</span>
          <span className="block text-xs text-secondary">
            {t('Unduh laporan', 'Download report')} · CSV
          </span>
        </span>
        <HugeiconsIcon icon={Download01Icon} size={17} className="shrink-0" />
      </a>
    </>
  )
}

export function Transcript({ demo }: { demo: Demo }) {
  const { t, sent, sentFile, bill, name, go, account, screen } = demo
  const { held, debit } = balance(demo)

  return (
    <div className="space-y-7 text-sm leading-relaxed">
      <div className="ml-auto max-w-[90%] space-y-2 @[490px]:max-w-[75%]">
        {sentFile && (
          <div className="ml-auto flex w-fit items-center gap-2 rounded-lg border border-line-control px-3 py-2 text-xs">
            <File size={16} className="text-success" />
            {demoFile}
          </div>
        )}
        <p className="user-message-bubble ml-auto w-fit whitespace-pre-wrap break-words rounded-2xl rounded-br-md px-4 py-2.5">
          {sent}
        </p>
      </div>
      <div className="flex items-start gap-3">
        <Face demo={demo} size={36} />
        <div className="min-w-0 grow space-y-3" role="status">
          <p className="break-words font-semibold">{name}</p>
          {bill === 'running' && (
            <>
              <p className="flex items-center gap-2">
                <span className="size-2 rounded-full bg-accent-primary motion-safe:animate-pulse" />
                {sentFile
                  ? t('Merangkum penjualan mingguan…', 'Summarizing weekly sales…')
                  : t('Menyiapkan jawaban…', 'Preparing a response…')}
              </p>
              {held > 0 && (
                <p className="text-[13px] text-secondary">
                  {format(t, held)}{' '}
                  {t(
                    'kredit ditahan sementara · Batas 10 kredit',
                    'credits on hold · 10-credit limit',
                  )}
                </p>
              )}
              {!demo.activeDemo && (
                <Button size="sm" variant="secondary" onClick={() => go('done', { bill: 'done' })}>
                  {t('Tampilkan hasil simulasi', 'Show simulated result')}
                  <ArrowRight />
                </Button>
              )}
            </>
          )}
          {bill === 'stopped' && (
            <>
              <p>
                {t(
                  'Proses dihentikan. Hasil yang sudah ada tetap tersimpan.',
                  'Run stopped. Existing results have been saved.',
                )}
              </p>
              {held > 0 && (
                <p className="text-secondary">
                  {t(
                    'Biaya akhir sedang diperiksa. Kamu tidak perlu mengirim ulang.',
                    'We’re checking the final charge. You don’t need to send again.',
                  )}
                </p>
              )}
              <Button
                variant="secondary"
                size="sm"
                onClick={() => go('usage', { returnTo: screen })}
              >
                {t('Lihat pemakaian', 'View usage')}
              </Button>
            </>
          )}
          {bill === 'limit' && (
            <p>
              {t(
                'Dua minggu pertama selesai dirangkum. Minggu ketiga dan keempat masih tersisa.',
                'I summarized the first two weeks. Weeks three and four remain.',
              )}
            </p>
          )}
          {bill === 'done' && (
            <>
              <SampleResponse demo={demo} />
              <button
                type="button"
                className="flex cursor-pointer flex-wrap items-center gap-1.5 rounded-md text-left text-xs text-secondary hover:text-main"
                onClick={() => go('receipt', { receiptFrom: screen, record: 0 })}
              >
                <CircleCheck size={15} className="text-success" />
                {account === 'cloud'
                  ? `${debit} ${t('kredit', 'credits')}`
                  : t('Biaya pribadi', 'Self-funded')}
                <span>·</span>
                {account === 'local' ? 'MacBook Air' : t('4 mnt 12 dtk', '4m 12s')}
                <ChevronRight size={14} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
