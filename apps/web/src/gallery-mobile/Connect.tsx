// Outside the app's own pages: connecting a server, the lock screen and home screen widgets.
import clsx from 'clsx'
import { motion } from 'framer-motion'
import { Fingerprint, ScanFace, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { encode } from 'uqr'

import { BigButton, Face, IconButton } from './kit'
import { useApp } from './store'

function Code() {
  const { data, size } = useMemo(
    () => encode('https://ngertiin.contoh.id/pair/K7Q4', { border: 0 }),
    [],
  )

  return (
    <svg
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      shapeRendering="crispEdges"
      className="size-full"
      aria-hidden
    >
      <path
        fill="currentColor"
        d={data
          .flatMap((row, y) =>
            row.flatMap((on, x) => (on ? [`M${String(x)} ${String(y)}h1v1h-1z`] : [])),
          )
          .join('')}
      />
    </svg>
  )
}

export function Connect() {
  const { setCover, notify, os } = useApp()
  const [step, setStep] = useState<'scan' | 'address' | 'code' | 'ready'>('scan')
  const [address, setAddress] = useState('')
  const [digits, setDigits] = useState('')
  const Biometric = os === 'ios' ? ScanFace : Fingerprint

  useEffect(() => {
    if (digits.length < 6) return
    const timer = window.setTimeout(() => setStep('ready'), 500)

    return () => window.clearTimeout(timer)
  }, [digits])
  const title = {
    scan: 'Arahkan ke kode di komputermu',
    address: 'Alamat server kamu',
    code: 'Cek email kamu',
    ready: 'Kantormu sudah di ponsel',
  }[step]
  const about = {
    scan: 'Buka Ngertiin di web atau Mac, lalu pilih Akun, Sambungkan ponsel.',
    address: 'Bisa server Ngertiin, atau server yang kamu jalankan sendiri.',
    code: 'Kode enam angka dikirim ke andra@contoh.id.',
    ready:
      'Lima Bot dan tiga komputer tersambung. Pekerjaan tetap berjalan di sana, bukan di ponsel ini.',
  }[step]

  return (
    <div className="flex h-full flex-col bg-surface-canvas pt-[var(--m-top)]">
      <div className="flex justify-end px-2">
        <IconButton icon={X} label="Tutup" onClick={() => setCover(null)} />
      </div>
      <div className="grid min-h-0 grow place-items-center px-8">
        {step === 'scan' && (
          <button
            type="button"
            onClick={() => setStep('code')}
            aria-label="Pindai kode contoh"
            className="m-viewfinder relative size-[272px] p-11 text-[#1a1820]"
          >
            <Code />
            <i className="m-scanline" />
          </button>
        )}
        {step === 'address' && (
          <input
            ref={(element) => element?.focus({ preventScroll: true })}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            aria-label="Alamat server"
            inputMode="url"
            placeholder="ngertiin.kantormu.id"
            className="min-h-16 w-full rounded-[18px] bg-surface-sunken px-5 text-[21px] text-primary placeholder:text-tertiary"
          />
        )}
        {step === 'code' && (
          <label className="relative flex gap-2">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <span
                key={i}
                className={clsx(
                  'grid h-16 w-[46px] place-items-center rounded-[14px] bg-surface-sunken text-[27px] font-semibold tabular-nums text-primary',
                  i === digits.length && 'ring-2 ring-line-focus',
                )}
              >
                {digits[i]}
              </span>
            ))}
            <input
              ref={(element) => element?.focus({ preventScroll: true })}
              value={digits}
              onChange={(event) => setDigits(event.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label="Kode enam angka"
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>
        )}
        {step === 'ready' && (
          <motion.div
            initial={{ scale: 0.85 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', damping: 12 }}
            className="flex -space-x-5"
          >
            {['luna', 'mochi', 'aria'].map((id, i) => (
              <Face key={id} id={id} size={i === 1 ? 132 : 108} live />
            ))}
          </motion.div>
        )}
      </div>
      <div className="px-6 pb-[calc(var(--m-bottom)+10px)]">
        <h1 className="text-balance text-[31px] font-semibold leading-[1.14] tracking-[-0.02em] text-primary">
          {title}
        </h1>
        <p className="mb-7 mt-3 text-[17px] leading-relaxed text-secondary">{about}</p>
        {step === 'scan' && (
          <BigButton tone="quiet" className="w-full" onClick={() => setStep('address')}>
            Ketik alamat server
          </BigButton>
        )}
        {step === 'address' && (
          <BigButton
            className="w-full"
            disabled={!address.includes('.')}
            onClick={() => setStep('code')}
          >
            Sambungkan
          </BigButton>
        )}
        {step === 'code' && (
          <BigButton tone="quiet" className="w-full" onClick={() => setDigits('482915')}>
            Tempel 482915 dari Mail
          </BigButton>
        )}
        {step === 'ready' && (
          <BigButton
            className="w-full"
            onClick={() => {
              setCover(null)
              notify('Studio Pagi tersambung')
            }}
          >
            <Biometric size={21} aria-hidden /> Kunci dengan{' '}
            {os === 'ios' ? 'Face ID' : 'sidik jari'}
          </BigButton>
        )}
      </div>
    </div>
  )
}
