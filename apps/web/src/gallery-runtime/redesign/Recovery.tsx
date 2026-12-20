import { Cloud } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'

import { Composer, ConversationSurface } from './ConversationSurface'
import { Select } from './Fields'
import { issues, useAccount, useFlow } from './flow'
import { Action, Choice, Note } from './ui'

function RestoreSettings({ back }: { back: () => void }) {
  const { state, next } = useFlow()
  const [model, set] = useState('GPT-5.2')

  return (
    <div className="space-y-2">
      {state === 'admin' ? (
        <Note>Hubungkan kembali Research dengan API key contoh. Draf tetap memakai akun tim.</Note>
      ) : (
        <Select
          label="Model yang didukung"
          value={model}
          set={set}
          options={['GPT-5.2', 'GPT-5 mini']}
        />
      )}
      <div className="flex gap-1">
        <Action secondary onClick={back}>
          Batal
        </Action>
        <Action onClick={next}>{state === 'admin' ? 'Hubungkan kembali' : 'Gunakan model'}</Action>
      </div>
    </div>
  )
}
function RecoveryNotice() {
  const { state, screen, id, go, next } = useFlow()
  const [checking, check] = useState(false)
  const [settings, open] = useState(false)

  if (settings) return <RestoreSettings back={() => open(false)} />

  if (screen === 'activeChat' || screen === 'restored') return null
  if (screen === 'pausedChat') {
    const canResume = state !== 'noManage'

    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-sunken px-2 py-1 text-[13px]">
        <Note>
          {canResume
            ? 'Komputer dijeda. Lanjutkan dengan akun yang sama saat kamu siap.'
            : 'Minta pemilik atau pengelola mengaktifkan komputer ini.'}
        </Note>
        {canResume && (
          <Button size="sm" onClick={next}>
            Lanjutkan komputer
          </Button>
        )}
      </div>
    )
  }
  if (state === 'checkingKey')
    return (
      <Choice
        label="Memeriksa akses Research…"
        detail="Draf tetap tersimpan."
        icon={<Cloud size={18} />}
      />
    )
  const issue = issues[state] ?? [
    'Claude Code terputus',
    'Masuk lagi sebelum mengirim pesan.',
    state === 'card' ? 'Masuk & kirim ulang' : 'Masuk lagi',
  ]
  const retry = () => {
    if (state === 'admin' || state === 'personalModel') return open(true)
    if (state === 'revoked' || state === 'orgModel') {
      check(true)

      return
    }
    if (id === 'repair' && state === 'offline') return go('ready')
    next()
  }

  return (
    <div className="space-y-2">
      <Note alert>
        <strong>{issue[0]}. </strong>
        {checking ? 'Akses belum dipulihkan. Hubungi admin tim.' : issue[1]}
      </Note>
      <Button size="sm" variant="secondary" onClick={retry}>
        {issue[2]}
      </Button>
    </div>
  )
}

export function Recovery() {
  const { screen } = useFlow()
  const account = useAccount()
  const locked = !['activeChat', 'restored'].includes(screen)

  return (
    <ConversationSurface title="Persiapan peluncuran">
      {screen === 'restored' && (
        <p role="status" className="text-[13px] text-status-success">
          Akun aktif kembali. Drafmu tetap ada.
        </p>
      )}
      <RecoveryNotice />
      <Composer account={account} locked={locked} />
    </ConversationSurface>
  )
}
