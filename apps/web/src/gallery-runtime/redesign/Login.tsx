import { Clock3, Cloud, KeyRound } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'

import { Field } from './Fields'
import { label, useAccount, useFlow } from './flow'
import { Action, Brand, Choice, CopyCode, Note, Sheet } from './ui'

import type { Account } from './flow'

export function Login() {
  const { next } = useFlow()

  return <LoginForm account={useAccount()} onDone={next} />
}

export function LoginForm({
  account,
  onDone,
  back,
}: {
  account: Account
  onDone: () => void
  back?: () => void
}) {
  const { screen, state, data, patch } = useFlow()
  const [mode, set] = useState(screen === 'expired' ? 'failed' : state)
  const [code, enter] = useState('')
  const [sample, fill] = useState(false)
  const claude = account === 'claude-code'
  const connected = (apiKey = false) => {
    patch({ account, apiKey, model: '' })
    onDone()
  }

  if (mode === 'failed')
    return (
      <Sheet
        scene="repair"
        title="Kode sudah kedaluwarsa"
        detail={`Minta kode baru untuk ${label(account)} di ${data.device}. Drafmu tetap ada.`}
        actions={
          <Action onClick={() => (screen === 'expired' ? onDone() : set('normal'))}>
            Minta kode baru
          </Action>
        }
      />
    )
  if (['starting', 'installing'].includes(mode))
    return (
      <Sheet
        scene="wait"
        title={mode === 'starting' ? 'Menyiapkan login…' : `Menginstal ${label(account)}…`}
        detail={`Proses berjalan di ${data.device}. Biarkan dialog ini terbuka.`}
        actions={<Action onClick={() => set('normal')}>Lihat kode</Action>}
      />
    )
  if (mode === 'manage')
    return (
      <Sheet
        scene="key"
        title="Kelola API key pribadi"
        detail="Jika key dilepas, masuk lagi sebelum mengirim pesan dari akun ini."
        actions={<Action onClick={() => set('remove')}>Lepas key</Action>}
      >
        <Choice label={label(account)} detail={data.device} icon={<KeyRound size={19} />} />
      </Sheet>
    )
  if (mode === 'remove')
    return (
      <Sheet
        scene="repair"
        title="Lepas API key?"
        detail={`Key akan dilepas dari ${label(account)} di ${data.device}.`}
        back={() => set('manage')}
        actions={
          <>
            <Action secondary onClick={() => set('manage')}>
              Batal
            </Action>
            <Action onClick={() => set('normal')}>Ya, lepas key</Action>
          </>
        }
      />
    )
  if (mode === 'key')
    return (
      <Sheet
        scene="key"
        title="Gunakan API key pribadi"
        detail="Pemakaian ditagihkan ke akun API pribadi. Gunakan key contoh di galeri ini."
        back={() => set('normal')}
        actions={
          <Action disabled={!sample} onClick={() => connected(true)}>
            Gunakan key
          </Action>
        }
      >
        <Choice
          icon={<KeyRound size={17} />}
          label={sample ? 'demo-••••••••1234' : 'Isi key contoh'}
          selected={sample}
          onClick={() => fill(!sample)}
        />
      </Sheet>
    )
  if (['opencode', 'pi'].includes(account)) return <Provider inline onDone={() => connected()} />

  return (
    <Sheet
      scene="key"
      back={back}
      title={claude ? 'Masuk dengan Claude' : 'Masuk dengan ChatGPT'}
      detail={
        claude
          ? 'Salin kode dari Claude dan masukkan di sini. Gunakan DEMO untuk simulasi.'
          : 'Salin kode ini, lalu setujui akses di ChatGPT. Di galeri, persetujuan hanya disimulasikan.'
      }
      actions={
        <Action arrow disabled={claude && code.trim() !== 'DEMO'} onClick={() => connected()}>
          {claude ? 'Hubungkan akun' : 'Buka ChatGPT'}
        </Action>
      }
    >
      {claude ? (
        <Field label="Kode dari Claude" value={code} set={enter} placeholder="DEMO" />
      ) : (
        <CopyCode value="NGRT-4826" />
      )}
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-secondary">
        <span className="flex items-center gap-1.5">
          <Clock3 size={14} />
          Berlaku 15 menit
        </span>
        <Button variant="ghost" size="sm" onClick={() => set('key')}>
          Pakai API key
        </Button>
      </div>
    </Sheet>
  )
}

function providerList(list: string[], query: string) {
  return list.filter((name) => name.toLowerCase().includes(query.toLowerCase()))
}
export function Provider({ inline = false, onDone }: { inline?: boolean; onDone?: () => void }) {
  const { state, screen, patch, data, go, next } = useFlow()
  const account = useAccount()
  const [failed, fail] = useState(false)
  const [retry, again] = useState(false)
  const [sample, fill] = useState(false)
  const [selected, select] = useState('')

  if (failed)
    return (
      <Sheet
        scene="repair"
        title="Login belum terverifikasi"
        detail="OpenCode belum menerima konfirmasi akun. Chat belum bisa dimulai."
        actions={
          <Action
            onClick={() => {
              again(true)
              fail(false)
            }}
          >
            Coba lagi
          </Action>
        }
      />
    )
  const authorize = () => {
    if (state === 'unverified' && !retry) return fail(true)
    if (onDone) return onDone()
    if (screen === 'provider') return go(state === 'input' ? 'ready' : 'authorize')
    next()
  }
  const secret = state === 'input' || selected === 'Anthropic'

  if (secret || screen === 'authorize' || state === 'browser' || selected)
    return (
      <Sheet
        scene="key"
        title={`Hubungkan ${selected || data.provider}`}
        detail={`Beri ${label(account)} akses di ${data.device}. Galeri ini hanya menggunakan data contoh.`}
        back={selected ? () => select('') : undefined}
        actions={
          <Action arrow disabled={secret && !sample} onClick={authorize}>
            {secret ? 'Hubungkan akun' : 'Setujui di browser'}
          </Action>
        }
      >
        {secret ? (
          <Choice
            label={sample ? 'demo-••••••••' : 'Gunakan key contoh'}
            icon={<KeyRound size={17} />}
            selected={sample}
            onClick={() => fill(!sample)}
          />
        ) : (
          <Note>Login selesai setelah penyedia mengonfirmasi akunmu.</Note>
        )}
      </Sheet>
    )
  const pick = (provider: string) => {
    patch({ provider })
    if (inline) return select(provider)
    if (provider === 'Anthropic') go('provider', 'input')
    else go('authorize')
  }

  return <ProviderList inline={inline} pick={pick} />
}
function ProviderList({ inline, pick }: { inline: boolean; pick: (name: string) => void }) {
  const { state, go } = useFlow()
  const account = useAccount()
  const [query, search] = useState('')
  const expanded = state === 'search'
  const all = ['OpenAI', 'Anthropic', 'Google', 'Azure', 'DeepSeek', 'Mistral', 'OpenRouter', 'xAI']
  const visible = providerList(expanded ? all : all.slice(0, 3), query)

  return (
    <Sheet
      scene="computer"
      title="Pilih penyedia model"
      detail={`Gunakan akun penyedia yang sudah kamu miliki di ${label(account)}.`}
    >
      {expanded && (
        <Field label="Cari penyedia" value={query} set={search} placeholder="Nama penyedia" />
      )}
      <div className="grid grid-cols-1 gap-2 @[420px]:grid-cols-2">
        {visible.map((item) => (
          <Choice
            key={item}
            label={item}
            icon={
              item === 'OpenAI' || item === 'Anthropic' ? (
                <Brand account={item === 'OpenAI' ? 'codex' : 'claude-code'} />
              ) : (
                <Cloud size={17} />
              )
            }
            onClick={() => pick(item)}
          />
        ))}
        {!visible.length && <Note>Tidak ada penyedia yang cocok. Coba nama lain.</Note>}
      </div>
      {!expanded && !inline && (
        <Button variant="ghost" size="sm" onClick={() => go('provider', 'search')}>
          Lihat semua penyedia
        </Button>
      )}
    </Sheet>
  )
}
