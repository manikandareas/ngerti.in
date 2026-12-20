import { createContext, useContext } from 'react'

import { AGENT_PROVIDER } from '../../types/runtime'
import { modelConfig, teamKey } from '../samples'

import type { Route } from '../journeys'

export type Account = 'codex' | 'claude-code' | 'opencode' | 'pi' | 'research' | 'external'
export const claude = 'claude-code'
export const providers: Account[] = ['codex', claude, 'opencode', 'pi']
export const choices: Account[] = ['research', 'codex', claude]
export const chatStates: Record<Account, string> = {
  codex: 'codexChat',
  [claude]: 'claudeChat',
  opencode: 'openCodeChat',
  pi: 'piChat',
  research: 'teamChat',
  external: 'codexChat',
}
export function label(account: Account) {
  if (account === 'research') return teamKey.label
  if (account === 'external') return 'studio.example'

  return AGENT_PROVIDER[account].label
}
export function billing(account: Account, key = false) {
  if (account === 'research') return 'API key tim'
  if (account === 'external') return 'Runtime tim'
  if (key) return 'API key pribadi'

  return account === 'pi' || account === 'opencode' ? 'Akun provider pribadi' : 'Langganan pribadi'
}
function exampleDraft(id: string) {
  if (['workspace', 'first', 'home', 'personal', 'pending', 'draft'].includes(id)) return ''
  if (['grant', 'resume'].includes(id)) return 'Tinjau daftar persiapan peluncuran sebelum Jumat.'

  return 'Rangkum catatan rilis untuk tim.'
}

export function initialData(id: string) {
  return {
    name: 'Mochi',
    look: { ears: 0, color: 0 },
    avatar: '07-ada',
    device: id === 'desktop' || id === 'join' ? 'Studio Mac' : 'Cloud pribadi',
    account: undefined as Account | undefined,
    alias: 'Claude Code 2',
    keyName: 'Research',
    provider: 'OpenAI',
    model: '',
    effort: 'Sedang',
    apiKey: false,
    destination: '',
    project: 'Studio Web',
    branch: 'main',
    access: 'Pribadi',
    members: [] as string[],
    oneTime: false,
    checking: false,
    external: 'studio.example',
    season: 0,
    draft: exampleDraft(id),
  }
}
export type Draft = ReturnType<typeof initialData>
export type Flow = {
  route: Route
  id: string
  screen: string
  state: string
  data: Draft
  patch: (changes: Partial<Draft>) => void
  go: (screen: string, state?: string, journey?: string) => void
  next: () => void
  back: () => void
  restart: () => void
  finish: (title: string, detail: string) => void
}
export const Night = createContext(false)
export const FlowContext = createContext<Flow | null>(null)
export function useFlow() {
  const flow = useContext(FlowContext)

  if (!flow) throw new Error('Missing runtime prototype')

  return flow
}
export function useAccount(): Account {
  const { id, screen, state, data } = useFlow()
  const explicit = choices.concat('pi', 'opencode').find((item) => chatStates[item] === state)

  if (explicit) return explicit
  if (['team', 'teamReady', 'sameKey'].includes(state) || ['team', 'resume', 'grant'].includes(id))
    return 'research'
  if (id === 'pair') return 'external'
  if (state === 'reconnect' || ['picker', 'failure', 'fallback', 'bound'].includes(screen))
    return claude
  if (data.account) return data.account
  if (id === 'provider') return 'opencode'
  if (['workspace', 'pending', 'home'].includes(id)) return 'research'
  if (['another', 'repair'].includes(id)) return claude

  return 'codex'
}
export function accountName(account: Account, { id, data }: Flow) {
  if (account === 'research') return data.keyName
  if (account === 'external') return data.external
  if (account === claude && id === 'another') return data.alias

  return label(account)
}
export const issues: Partial<Record<string, [string, string, string]>> = {
  catalog: [
    'Katalog belum tersedia',
    'Perbarui komputer untuk memeriksa model yang didukung.',
    'Periksa lagi',
  ],
  orgModel: [
    'Model belum tersedia',
    'Minta admin tim mengaktifkan model yang didukung untuk Research.',
    'Periksa lagi',
  ],
  personalModel: [
    'Pilih model yang didukung',
    'Periksa daftar model di pengaturan akun pribadi.',
    'Pilih model',
  ],
  blockedPersonal: [
    'Akun pribadi terputus',
    'Sambungkan kembali akun ini di pengaturan provider.',
    'Hubungkan lagi',
  ],
  revoked: [
    'Akses Research dicabut',
    'Minta admin tim memulihkan akses. Akunmu tidak diganti.',
    'Periksa lagi',
  ],
  admin: [
    'Research perlu dihubungkan ulang',
    'Sebagai pengelola, kamu bisa memperbarui koneksi di pengaturan provider.',
    'Kelola koneksi',
  ],
  missing: [
    'Komputer tidak ditemukan',
    'Cek apakah komputer asal masih terhubung ke workspace.',
    'Periksa lagi',
  ],
  offline: [
    'Komputer sedang offline',
    'Nyalakan komputer dan pastikan internetnya terhubung.',
    'Coba lagi',
  ],
  paused: [
    'Komputer dijeda',
    'Aktifkan kembali untuk menggunakan akun di komputer ini.',
    'Lanjutkan komputer',
  ],
  pausedOwner: [
    'Komputer dijeda',
    'Aktifkan komputer sebelum mulai chat dengan akun yang sama.',
    'Lanjutkan komputer',
  ],
  retry: ['Akun belum termuat', 'Koneksi terputus saat memuat daftar akun.', 'Muat ulang'],
  error: ['Akun belum termuat', 'Periksa koneksi lalu coba lagi.', 'Coba lagi'],
  models: [
    'Model belum termuat',
    'Akun sudah tersambung. Coba muat ulang daftar model.',
    'Muat ulang',
  ],
}

export function models(account: Account) {
  const config = modelConfig(account, {})

  return (
    config.options.find((item) => item.kind === 'model')?.options.map((item) => item.name) ?? []
  )
}
