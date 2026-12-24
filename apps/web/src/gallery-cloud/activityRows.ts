import { CalendarClock, Edit, MessageSquare, Monitor } from '../components/code/icons'

import { balance, reference } from './billing'

import type { Demo, Translate } from './scenarios'

export const time = (t: Translate, seconds: number) => {
  const minutes = Math.floor(seconds / 60)

  return (
    [
      minutes > 0 && String(minutes) + t(' mnt', 'm'),
      seconds % 60 > 0 && String(seconds % 60) + t(' dtk', 's'),
    ]
      .filter(Boolean)
      .join(' ') || '—'
  )
}

export function rows(demo: Demo) {
  const { t, bill, task, account, sentFile, name } = demo
  const { held, cost, seconds } = balance(demo)
  const current = {
    id: 0,
    title: sentFile
      ? t('Laporan penjualan November', 'November sales report')
      : t(`Percakapan dengan ${name}`, `Chat with ${name}`),
    kind: task ? 'Task' : 'Chat',
    icon: task ? Edit : MessageSquare,
    date: t('24 Des', 'Dec 24'),
    at: '10.24',
    charged: cost,
    held,
    account,
    seconds,
    code: reference,
    reserved: bill === 'limit' ? 10 : 1.8,
  }

  return [
    ...(bill === 'ready' ? [] : [current]),
    {
      id: 1,
      title: t('Ringkasan penjualan harian', 'Daily sales digest'),
      kind: 'Routine',
      icon: CalendarClock,
      date: t('23 Des', 'Dec 23'),
      at: '09.00',
      charged: 0.18,
      held: 0,
      seconds: 147,
      code: 'NG-4FGA-89WB',
      account: 'cloud' as const,
      reserved: 0.9,
    },
    {
      id: 2,
      title: t('Siapkan agenda rapat', 'Prepare meeting agenda'),
      kind: 'Task',
      icon: Edit,
      date: t('22 Des', 'Dec 22'),
      at: '14.06',
      charged: 0.006,
      held: 0,
      seconds: 55,
      code: 'NG-9T6X-T7QB',
      account: 'cloud' as const,
      reserved: 0.1,
    },
    {
      id: 3,
      title: t('Buka folder proyek', 'Open project folder'),
      kind: 'Manual',
      icon: Monitor,
      date: t('21 Des', 'Dec 21'),
      at: '16.30',
      charged: 0,
      held: 0,
      seconds: 480,
      code: 'NG-2L9D-NK4X',
      account: 'own' as const,
      reserved: 0,
    },
  ]
}
