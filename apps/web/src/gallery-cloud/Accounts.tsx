import clsx from 'clsx'
import { useState } from 'react'

import { Check, Laptop, Plus } from '../components/code/icons'
import { Button } from '../components/ui/button'

import { accountName, balance, computerName, team } from './billing'
import { AccountMark, Pair, Sheet } from './Shared'

import type { Account, Demo } from './scenarios'

export function Accounts({
  demo,
  value,
  choose,
}: {
  demo: Demo
  value: Account
  choose: (key: Account) => void
}) {
  const { t, issue } = demo
  const { credits, hours, expired, empty } = balance(demo)
  const noComputer = !demo.hasSeat || expired || issue === 'time'
  const locked = noComputer || empty || issue === 'offline'
  const [connecting, setConnecting] = useState(false)
  const options: { key: Account; detail: string; disabled?: boolean }[] = [
    {
      key: 'cloud',
      detail: t(
        `${credits} kredit AI · ${hours} dari ${team}`,
        `${credits} AI credits · ${hours} from ${team}`,
      ),
      disabled: locked,
    },
    {
      key: 'own',
      detail: t('API pribadi · Waktu komputer dari tim', 'Personal API · Team computer time'),
      disabled: noComputer,
    },
  ]

  if (demo.newAccount || noComputer)
    options.push({
      key: 'local',
      detail: t('API pribadi · MacBook Air', 'Personal API · MacBook Air'),
    })

  return (
    <div>
      <div className="space-y-2">
        {options.map(({ key, detail, disabled }) => (
          <label
            key={key}
            className={clsx(
              'flex min-h-[66px] items-center gap-3 rounded-xl border bg-surface-sheet px-3.5 py-2.5',
              value === key && !disabled
                ? 'border-line-focus/75 bg-accent-primary/5 ring-1 ring-accent-primary/10'
                : 'border-line-control',
              disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:border-line-active',
            )}
          >
            <span className="grid size-8 shrink-0 place-items-center">
              {key === 'local' ? <Laptop size={25} /> : <AccountMark account={key} />}
            </span>
            <span className="min-w-0 grow text-sm text-main">
              <span className="block font-medium">
                {key === 'local' ? t('Pakai Mac saya', 'Use my Mac') : accountName(t, key)}
              </span>
              <span className="block text-xs leading-[18px] text-secondary">
                {disabled ? t('Saat ini tidak tersedia', 'Currently unavailable') : detail}
              </span>
            </span>
            <input
              type="radio"
              name="ai-account"
              value={key}
              className="peer sr-only"
              disabled={disabled}
              checked={value === key}
              onChange={() => choose(key)}
            />
            <span
              className={clsx(
                'grid size-[17px] shrink-0 place-items-center rounded-full border peer-focus-visible:ring-2 peer-focus-visible:ring-line-focus peer-focus-visible:ring-offset-2',
                value === key && !disabled
                  ? 'border-action-primary bg-action-primary text-inverse'
                  : 'border-line-active',
              )}
            >
              {value === key && !disabled && <Check size={12} strokeWidth={2.6} />}
            </span>
          </label>
        ))}
      </div>
      {!noComputer && !demo.newAccount && (
        <div className="mt-2">
          {connecting ? (
            <div className="space-y-2 rounded-lg bg-surface-sunken p-3 text-[13px] text-secondary">
              <p>
                {t(
                  'Hubungkan akun OpenAI di MacBook Air untuk menggunakan komputer sendiri.',
                  'Connect OpenAI on MacBook Air to work on your own computer.',
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    demo.change({ newAccount: true })
                    choose('local')
                  }}
                >
                  {t('Simulasikan koneksi', 'Simulate connection')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConnecting(false)}>
                  {t('Batal', 'Cancel')}
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant="plain"
              onClick={() => setConnecting(true)}
              className="inline-flex min-h-7 items-center gap-1.5 rounded-md text-[13px] font-medium text-secondary hover:text-main"
            >
              <Plus size={15} />
              {t('Hubungkan akun lain', 'Connect another account')}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

export function ChooseAccount({ demo }: { demo: Demo }) {
  const { t, account, go, origin, issue } = demo
  const [next, choose] = useState(account)
  const close = () => go(origin)
  const canUse =
    next === 'local' ||
    (demo.hasSeat &&
      !(issue === 'expired' || issue === 'time') &&
      (next === 'own' || !(issue === 'empty' || issue === 'offline')))
  const back = demo.task ? 'task' : 'chat'

  return (
    <Sheet
      title={t('Pilih akun AI', 'Choose AI account')}
      close={close}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t('Batal', 'Cancel')}
          </Button>
          <Button
            disabled={!canUse}
            onClick={() =>
              next === account && origin !== 'later'
                ? close()
                : go(back, { account: next, bill: 'ready', settled: false, origin: back })
            }
          >
            {t('Pakai akun ini', 'Use this account')}
          </Button>
        </>
      }
    >
      <Accounts demo={demo} value={next} choose={choose} />
      {canUse && (
        <dl>
          <Pair label={t('Biaya AI', 'AI cost')}>
            {next === 'cloud' ? team : t('Akun OpenAI kamu', 'Your OpenAI account')}
          </Pair>
          <Pair label={t('Komputer', 'Computer')}>{computerName(t, next)}</Pair>
        </dl>
      )}
      {next !== account && canUse && (
        <p>
          {next === 'local' || account === 'local'
            ? t(
                'Draf tetap ada. File dan sesi lama tetap di komputer asal. Tidak ada Task lain yang berubah.',
                'Your draft stays here. Files and sessions stay on the original computer. Other Tasks are unchanged.',
              )
            : t(
                'Hanya pesan berikutnya yang memakai akun ini. Draf, file, dan riwayat chat tetap ada.',
                'Only future messages use this account. Your draft, files and chat history stay here.',
              )}
        </p>
      )}
    </Sheet>
  )
}
