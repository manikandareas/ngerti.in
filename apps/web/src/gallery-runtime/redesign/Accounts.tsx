import { Plus, RefreshCw } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'

import { Field, Select } from './Fields'
import { claude, issues, label, providers, useFlow } from './flow'
import { LocalAccounts } from './Settings'
import { Action, Brand, Choice, Sheet } from './ui'

import type { Account } from './flow'

function Unavailable() {
  const { state, go, screen } = useFlow()
  const scene = state === 'paused' ? 'sleep' : 'repair'
  const waiting = state === 'checking' || state === 'waiting'
  const [title, detail, action] = issues[state] ?? [
    state === 'checking' ? 'Memeriksa akun…' : 'Menghubungkan komputer…',
    'Akun akan muncul setelah pemeriksaan selesai.',
    'Lihat hasil',
  ]

  return (
    <Sheet
      scene={waiting ? 'wait' : scene}
      title={title}
      detail={detail}
      actions={<Action onClick={() => go(screen, 'single')}>{action}</Action>}
    />
  )
}

const descriptions: Partial<Record<Account, string>> = {
  codex: 'Masuk dengan ChatGPT',
  [claude]: 'Masuk dengan akun Claude',
  opencode: 'Pilih penyedia model',
  pi: 'Pilih penyedia model',
}

function accountOptions(
  id: string,
  screen: string,
  state: string,
  device: string,
): { title: string; detail?: string; list: Account[] } {
  if (screen === 'registered')
    return {
      title: 'Akun di Studio Mac',
      detail: 'Layanan lokal aktif. Pilih akun untuk mulai chat.',
      list: ['codex', claude],
    }
  if (id === 'another')
    return {
      title: 'Tambahkan akun kedua',
      detail: 'Sesi kedua terpisah dari akun Claude Code yang sudah ada.',
      list: [claude],
    }
  if (id === 'provider') return { title: 'Pilih aplikasi AI', list: ['opencode', 'pi'] }
  const list = screen === 'rented' ? providers.slice(0, 2) : providers

  return {
    title: 'Hubungkan akun AI',
    detail: state === 'multiple' ? undefined : `Pilih layanan AI untuk digunakan di ${device}.`,
    list,
  }
}

export function Accounts() {
  const { id, screen, state, data, go, patch, next, finish } = useFlow()
  const [stopped, stop] = useState(false)
  const [refreshed, refresh] = useState(false)
  const local = screen === 'registered'

  if (state === 'list') return <LocalAccounts />
  if (screen === 'name')
    return (
      <Sheet
        scene="team"
        title="Bedakan akun Claude kedua"
        detail="Nama ini hanya muncul di daftar akun dan chat."
        actions={
          <Action arrow disabled={!data.alias.trim()} onClick={next}>
            Masuk ke Claude
          </Action>
        }
      >
        <Field label="Nama akun" value={data.alias} set={(alias) => patch({ alias })} />
      </Sheet>
    )
  if (issues[state] || ['checking', 'waiting'].includes(state)) return <Unavailable />
  if (stopped)
    return (
      <Sheet
        scene="sleep"
        title="Layanan lokal berhenti"
        detail="Akun di Mac ini baru bisa digunakan lagi setelah layanan diaktifkan."
        actions={<Action onClick={() => stop(false)}>Aktifkan kembali</Action>}
      />
    )
  const start = (account: Account) => {
    patch({ account, apiKey: false, model: '' })
    if (local && account === claude) return go('ready')
    if (id === 'join')
      return finish(
        'Studio Mac terhubung',
        `${label(account)} dipilih di Studio Mac. Masuk dengan akun ini untuk mulai chat.`,
      )
    if (id === 'another') return go('name')
    if (id === 'provider') return go('provider')
    go('codex')
  }
  const { list, title, detail } = accountOptions(id, screen, state, data.device)

  return (
    <Sheet scene={local ? 'computer' : 'team'} title={title} detail={detail}>
      {state === 'multiple' && (
        <Select
          label="Komputer"
          options={['Cloud pribadi', 'Studio Mac']}
          value={data.device}
          set={(device) => patch({ device })}
        />
      )}
      <div className={list.length > 2 ? 'grid gap-2 @[460px]:grid-cols-2' : 'space-y-2'}>
        {list.map((account) => (
          <Choice
            key={account}
            icon={<Brand account={account} />}
            label={id === 'another' ? 'Tambah Claude Code' : label(account)}
            detail={local && account === claude ? 'Sudah terhubung' : descriptions[account]}
            onClick={() => start(account)}
          />
        ))}
      </div>
      {local ? (
        <div className="flex flex-wrap gap-1">
          <Button variant="ghost" size="sm" onClick={() => refresh(true)}>
            <RefreshCw size={14} />
            {refreshed ? 'Diperbarui' : 'Cek lagi'}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => stop(true)}>
            Hentikan layanan
          </Button>
        </div>
      ) : (
        state === 'multiple' && (
          <Button size="sm" variant="ghost" onClick={() => go('computer', undefined, 'cloud')}>
            <Plus size={15} />
            Tambah komputer
          </Button>
        )
      )}
    </Sheet>
  )
}
