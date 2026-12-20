import { ChevronDown, Cloud, LockKeyhole, Monitor, Users } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'

import { Select } from './Fields'
import { useFlow } from './flow'
import { AccountRow, Brand, Sheet } from './ui'

import type { ReactNode } from 'react'

function Settings({
  title,
  detail,
  children,
}: {
  title: string
  detail: string
  children: ReactNode
}) {
  return (
    <article
      data-surface="settings"
      className="mx-auto w-full max-w-[680px] space-y-6 py-6 text-sm"
    >
      <header className="space-y-1.5">
        <h3 className="text-[22px] font-semibold tracking-tight">{title}</h3>
        <p className="text-pretty text-[13px] leading-5 text-secondary">{detail}</p>
      </header>
      <div className="divide-y divide-line-control border-y border-line-control">{children}</div>
    </article>
  )
}

const row = 'flex flex-wrap items-center gap-3 py-4'

export function FallbackSettings() {
  const [saved, set] = useState('Codex · Cloud pribadi')

  return (
    <Settings
      title="Runtime cadangan"
      detail="Bot hanya bisa beralih otomatis jika akun dan komputernya sama. Tinjau perpindahan lain dari chat."
    >
      <div className={row}>
        <Brand account="claude-code" />
        <div className="min-w-36 flex-1">
          <p className="font-medium">Claude Code</p>
          <p className="text-xs text-secondary">Cloud pribadi</p>
        </div>
        <div className="w-full @[460px]:w-56">
          <Select
            label="Cadangan"
            value={saved}
            options={['Codex · Cloud pribadi', 'Tanpa cadangan']}
            set={set}
          />
        </div>
      </div>
      <p role="status" className="py-3 text-[13px] text-secondary">
        {saved === 'Tanpa cadangan' ? 'Cadangan dinonaktifkan.' : 'Cadangan tersimpan.'} Pesan yang
        gagal tidak dikirim ulang otomatis.
      </p>
    </Settings>
  )
}

export function LocalAccounts() {
  const { go, patch } = useFlow()
  const [open, show] = useState(true)

  if (open)
    return (
      <Sheet
        scene="computer"
        title="Penyedia lokal"
        detail="Studio Mac aktif. Pilih akun untuk bekerja di komputer ini."
        dismiss={() => show(false)}
      >
        <div className="space-y-2">
          <AccountRow
            account="codex"
            detail="Masuk dengan ChatGPT"
            onClick={() => {
              patch({ account: 'codex' })
              go('codex')
            }}
          />
          <AccountRow
            account="claude-code"
            detail="Siap digunakan"
            onClick={() => {
              patch({ account: 'claude-code' })
              go('ready')
            }}
          />
        </div>
      </Sheet>
    )

  return (
    <Settings
      title="Akun di Studio Mac"
      detail="Layanan lokal aktif. Pilih akun untuk bekerja di Mac ini."
    >
      <div className="py-3">
        <Button size="sm" variant="secondary" onClick={() => show(true)}>
          Penyedia lokal
        </Button>
      </div>
      {(['claude-code', 'codex'] as const).map((account) => (
        <div className={row} key={account}>
          <Brand account={account} />
          <div className="flex-1">
            <p className="font-medium">{account === 'codex' ? 'Codex' : 'Claude Code'}</p>
            <p className="text-xs text-secondary">
              {account === 'codex' ? 'Belum masuk' : 'Siap digunakan'}
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              patch({ account })
              go(account === 'codex' ? 'codex' : 'ready')
            }}
          >
            {account === 'codex' ? 'Masuk' : 'Gunakan'}
          </Button>
        </div>
      ))}
    </Settings>
  )
}

export function DeviceSettings({ manage }: { manage: () => void }) {
  const { state, go } = useFlow()
  const [expanded, expand] = useState(false)
  const mac = state === 'privateMac'
  const team = state === 'managed'
  const name = mac ? 'Studio Mac' : 'Cloud'

  return (
    <Settings
      title="Komputer"
      detail="Lihat komputer yang terhubung dan akun yang tersedia di masing-masing perangkat."
    >
      <div className={row}>
        {mac ? <Monitor size={21} /> : <Cloud size={21} />}
        <div className="min-w-32 flex-1">
          <p className="font-medium">
            {name} {team ? 'tim' : 'pribadi'}
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-secondary">
            <span className="size-1.5 rounded-full bg-status-success" />
            Aktif · {mac ? 'macOS' : 'Linux'}
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={expanded}
          onClick={() => expand(!expanded)}
        >
          1 akun <ChevronDown size={14} />
        </Button>
        {team ? (
          <Button size="sm" variant="secondary" onClick={manage}>
            <Users size={15} />
            Atur akses
          </Button>
        ) : (
          <span className="flex items-center gap-2 text-xs text-secondary">
            <LockKeyhole size={14} />
            Hanya kamu
          </span>
        )}
      </div>
      {expanded && (
        <div className={row}>
          <Brand account="codex" />
          <span className="mr-auto">Codex</span>
          <Button size="sm" variant="secondary" onClick={() => go('accounts', 'single', 'connect')}>
            Hubungkan akun
          </Button>
        </div>
      )}
      {!team && (
        <p className="py-3 text-[13px] text-secondary">
          Akses komputer pribadi tidak bisa dibagikan.
        </p>
      )}
    </Settings>
  )
}
