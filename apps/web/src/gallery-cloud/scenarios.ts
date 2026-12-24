import AiCloudIcon from '@hugeicons/core-free-icons/AiCloudIcon'
import Coins01Icon from '@hugeicons/core-free-icons/Coins01Icon'
import HourglassIcon from '@hugeicons/core-free-icons/HourglassIcon'
import InboxIcon from '@hugeicons/core-free-icons/InboxIcon'
import ReceiptTextIcon from '@hugeicons/core-free-icons/ReceiptTextIcon'
import Shield01Icon from '@hugeicons/core-free-icons/Shield01Icon'
import UserSwitchIcon from '@hugeicons/core-free-icons/UserSwitchIcon'
import WifiOff01Icon from '@hugeicons/core-free-icons/WifiOff01Icon'
import { HugeiconsIcon } from '@hugeicons/react'
import { createElement } from 'react'

import {
  AlertCircle,
  CalendarClock,
  CircleCheck,
  Edit,
  File,
  MessageSquare,
  Monitor,
  Pause,
  Play,
  Square,
  UserRoundCheck,
} from '../components/code/icons'

import type { IconSvgElement } from '@hugeicons/react'

function glyph(icon: IconSvgElement) {
  return function Glyph() {
    return createElement(HugeiconsIcon, { icon, size: 16, 'aria-hidden': true })
  }
}

export const groups = [
  ['Memulai', 'Getting started'],
  ['Percakapan', 'Conversation'],
  ['Pemakaian', 'Usage'],
  ['Batas & pemulihan', 'Limits & recovery'],
] as const

export const screens = [
  ['setup', 0, 'Buat Bot', 'Create a Bot', glyph(AiCloudIcon)],
  ['later', 0, 'Atur nanti', 'Set up later', CalendarClock],
  ['access', 0, 'Minta akses', 'Request access', UserRoundCheck],
  ['account', 0, 'Pilih akun AI', 'Choose AI account', glyph(UserSwitchIcon)],
  ['chat', 1, 'Chat pertama', 'First chat', MessageSquare],
  ['task', 1, 'Task baru', 'New Task', Edit],
  ['notice', 1, 'Persetujuan data', 'Data consent', glyph(Shield01Icon)],
  ['running', 1, 'Sedang bekerja', 'In progress', Play],
  ['done', 1, 'Hasil & biaya', 'Result & cost', CircleCheck],
  ['stopped', 1, 'Dihentikan', 'Stopped', Square],
  ['usage', 2, 'Paket & pemakaian', 'Plan & usage', glyph(Coins01Icon)],
  ['receipt', 2, 'Rincian aktivitas', 'Activity details', glyph(ReceiptTextIcon)],
  ['pending', 2, 'Kredit tertahan', 'Credits on hold', glyph(HourglassIcon)],
  ['low', 2, 'Peringatan kuota', 'Usage alerts', AlertCircle],
  ['empty', 3, 'Kredit AI habis', 'Out of AI credits', glyph(Coins01Icon)],
  ['time', 3, 'Waktu habis', 'Out of time', Monitor],
  ['limit', 3, 'Batas per tugas', 'Run limit', Pause],
  ['offline', 3, 'Gangguan layanan', 'Service outage', glyph(WifiOff01Icon)],
  ['changed', 3, 'Izin berubah', 'Notice changed', File],
  ['expired', 3, 'Paket berakhir', 'Expired plan', CalendarClock],
  ['routine', 3, 'Routine tertunda', 'Paused Routine', glyph(InboxIcon)],
] as const

export type Screen = (typeof screens)[number][0]
const failures = ['empty', 'time', 'limit', 'changed', 'offline', 'expired'] as const

export type Failure = (typeof failures)[number]
export function isFailure(key: Screen): key is Failure {
  return failures.some((failure) => key === failure)
}

export type Translate = (id: string, en: string) => string
export type Account = 'cloud' | 'own' | 'local'
export type Variant = 'A' | 'B' | 'C'

export type Options = {
  screen: Screen
  variant: Variant
  width: number
  dark: boolean
  english: boolean
}

export function options(): Options {
  const params = new URLSearchParams(location.search)
  const screen = screens.find(([id]) => id === params.get('screen'))?.[0] ?? 'setup'
  const variant = params.get('variant')
  const device = params.get('width')

  return {
    screen,
    variant: variant === 'B' || variant === 'C' ? variant : 'A',
    width: device === '320' || device === '390' ? Number(device) : 0,
    dark: params.get('theme') === 'ink',
    english: params.get('lang') === 'en',
  }
}

export function saveView(view: Options, push: boolean) {
  const url = new URL(location.href)

  url.search = ''
  url.searchParams.set('screen', view.screen)
  if (view.variant !== 'A') url.searchParams.set('variant', view.variant)
  if (view.width) url.searchParams.set('width', String(view.width))
  if (view.dark) url.searchParams.set('theme', 'ink')
  if (view.english) url.searchParams.set('lang', 'en')
  if (push) history.pushState(null, '', url)
  else history.replaceState(null, '', url)
}

export const demoFile = 'Penjualan-November.csv'
export function suggestions(t: Translate) {
  return [
    t(
      'Ringkas penjualan dari CSV ini dan buat laporan yang bisa diunduh.',
      'Summarize sales in this CSV and make a downloadable report.',
    ),
    t('Susun tiga prioritas untuk minggu ini.', 'Plan my top three priorities for this week.'),
    t('Buat agenda rapat tim untuk hari Senin.', 'Draft an agenda for the Monday team meeting.'),
  ]
}

// Every screen is a directly reviewable example. Only an in-gallery transition carries a user draft.
export function sample(screen: Screen, t: Translate) {
  const hasDraft = ['notice', 'account', 'empty', 'time', 'changed', 'offline', 'expired'].includes(
    screen,
  )
  let bill: 'ready' | 'done' | 'stopped' | 'pending' | 'running' | 'limit' = 'ready'

  if (['done', 'usage', 'low', 'receipt', 'routine'].includes(screen)) bill = 'done'
  if (screen === 'pending' || screen === 'stopped' || screen === 'running' || screen === 'limit')
    bill = screen

  return {
    name: 'Mochi',
    look: { ears: 0, color: 0 },
    account: (screen === 'access' ? 'local' : 'cloud') as Account,
    draft: hasDraft ? suggestions(t)[0] : '',
    attached: hasDraft,
    sent: suggestions(t)[0],
    sentFile: true,
    consent: !['setup', 'later', 'chat', 'notice', 'task', 'changed', 'access'].includes(screen),
    origin: 'chat' as Screen,
    task: screen === 'task',
    bill,
    returnTo: 'chat' as Screen,
    receiptFrom: 'usage' as Screen,
    low: 80,
    lowTime: false,
    paused: false,
    issue: ['empty', 'time', 'expired', 'low', 'offline', 'changed', 'limit', 'routine'].includes(
      screen,
    )
      ? screen
      : null,
    hasSeat: screen !== 'access',
    request: false,
    record: 0,
    settled: false,
    activeDemo: false,
    sendOnConsent: screen === 'notice',
    newAccount: false,
    recovery: 'blocked' as 'blocked' | 'ready' | 'resumed' | 'once',
  }
}

export type Sample = ReturnType<typeof sample>
export type Demo = Sample &
  Options & {
    t: Translate
    go: (screen: Screen, change?: Partial<Sample>) => void
    change: (patch: Partial<Sample>) => void
    variantChange: (variant: Variant) => void
  }
