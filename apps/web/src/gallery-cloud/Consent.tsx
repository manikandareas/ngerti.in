import { Scenery } from '../components/runtime/Scenery'
import { Button } from '../components/ui/button'

import { balance, expiry, format, team } from './billing'
import { Pair, Sheet } from './Shared'

import type { Demo } from './scenarios'

export function Consent({ demo, start }: { demo: Demo; start: () => void }) {
  const { t, sendOnConsent, origin, go, issue } = demo
  const close = () => go(origin)
  const accept = () => {
    demo.change({ consent: true, issue: issue === 'changed' ? null : issue })
    if (sendOnConsent) start()
    else go(demo.task ? 'task' : 'chat')
  }

  return (
    <Sheet
      title={
        issue === 'changed'
          ? t('Tinjau perubahan izin', 'Review updated notice')
          : t('Sebelum memakai Ngertiin AI', 'Before using Ngertiin AI')
      }
      close={close}
      art={<Scenery scene="cloud" />}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t('Batal', 'Cancel')}
          </Button>
          <Button onClick={accept}>
            {sendOnConsent ? t('Setujui & kirim', 'Agree & send') : t('Saya setuju', 'I agree')}
          </Button>
        </>
      }
    >
      <p>
        {t(
          'Untuk menjawab permintaanmu, Ngertiin meneruskan pesan, konteks chat, dan bagian file yang relevan ke DeepSeek Flash.',
          'To answer your request, Ngertiin sends your message, chat context and relevant file contents to DeepSeek Flash.',
        )}
      </p>
      <dl className="rounded-xl bg-surface-sunken px-3 py-2">
        <Pair label={t('Penyedia model', 'Model provider')}>DeepSeek</Pair>
        <Pair label={t('Lokasi contoh', 'Example location')}>
          {t('Tiongkok · simulasi', 'China · simulated')}
        </Pair>
        <Pair label={t('Kredit AI dan waktu', 'AI credits and time')}>{team}</Pair>
      </dl>
      <p>
        {t(
          'Izin ini juga berlaku untuk Routine yang kamu aktifkan. Jika penyedia atau ketentuannya berubah, kami akan meminta persetujuan lagi.',
          'This also covers Routines you enable. If the provider or terms change, we’ll ask again.',
        )}
      </p>
      <p className="text-xs text-tertiary">
        {t(
          'Pemberitahuan contoh · Versi 2 · Belum ada data yang dikirim.',
          'Sample notice · Version 2 · No data has been sent.',
        )}
      </p>
    </Sheet>
  )
}

export function Limits({ demo, close }: { demo: Demo; close: () => void }) {
  const { t, account, go, screen } = demo
  const { credits, hours } = balance(demo)

  return (
    <Sheet
      title={t('Biaya dan batas pemakaian', 'Costs and limits')}
      close={close}
      footer={<Button onClick={close}>{t('Mengerti', 'Got it')}</Button>}
    >
      <dl>
        <Pair label={t('Sumber biaya AI', 'AI payer')}>
          {account === 'cloud' ? team : t('OpenAI pribadi', 'Personal OpenAI')}
        </Pair>
        {account === 'cloud' && (
          <>
            <Pair label={t('Model', 'Model')}>DeepSeek Flash</Pair>
            <Pair label={t('Kredit tersedia', 'Available credits')}>{credits} / 150</Pair>
            <Pair label={t('Batas per tugas', 'Per run')}>
              {t('10 kredit · 45 menit', '10 credits · 45 min')}
            </Pair>
          </>
        )}
        {account !== 'local' && (
          <>
            <Pair label={t('Waktu komputer tim', 'Team computer time')}>
              {hours} / {t('60 jam', '60h')}
            </Pair>
            <Pair label={t('Berlaku hingga', 'Valid until')}>{expiry(t)}</Pair>
          </>
        )}
      </dl>
      {account === 'cloud' && (
        <p>
          {t(
            'Kredit ditahan sementara saat Bot bekerja. Biaya akhir mengikuti jumlah token. Sisa yang tidak terpakai dikembalikan.',
            'Credits are held while your Bot works. Final usage depends on tokens. Unused credits are released.',
          )}
        </p>
      )}
      {account !== 'local' && (
        <p>
          {t(
            'Komputer pribadi memakai waktu tim selama aktif dan dijeda setelah 15 menit tanpa aktivitas. Menutup tab tidak langsung menghentikannya.',
            'Your private Computer uses team time while awake and pauses after 15 idle minutes. Closing this tab won’t stop it.',
          )}
        </p>
      )}
      {account === 'cloud' && (
        <details>
          <summary className="cursor-pointer font-medium text-main">
            {t('Tarif kredit dan batas model', 'Credit rates and model limits')}
          </summary>
          <p className="mt-2">
            {t(
              'Per satu juta token, input dari cache memakai 0,6 kredit, input baru 30 kredit, dan output 120 kredit.',
              'Per million tokens, cached input costs 0.6 credits, uncached input 30 credits and output 120 credits.',
            )}
          </p>
          <p className="mt-1">
            {format(t, 128000)} input · {format(t, 16000)} output
          </p>
        </details>
      )}
      {account === 'cloud' && !demo.consent && (
        <button
          className="cursor-pointer font-medium text-link hover:underline"
          onClick={() => {
            close()
            go('notice', { origin: screen, sendOnConsent: false })
          }}
        >
          {t('Tinjau pemrosesan data', 'Review data processing')}
        </button>
      )}
    </Sheet>
  )
}
