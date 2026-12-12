import {
  localClock,
  NORMAL_DAILY_BUDGET,
  NORMAL_TOPIC_MS,
  URGENT_REPEAT_MS,
  withinActiveHours,
} from './proactive'

import type { OwnerSettings } from './chief-store'
import type { DeliveryKind, StoredReport } from './proactive-store'

export function nextOpening(owner: Pick<OwnerSettings, 'timeZone' | 'activeHours'>, now: Date) {
  const from = owner.activeHours.from
  const clock = localClock(now, owner.timeZone)
  const start = new Date(now)

  start.setUTCSeconds(0, 0)
  // Walk in real time through skipped or repeated local hours. A skipped opening
  // lands at the first representable active minute.
  const target = clock.hour < from ? clock.day : null
  const rough = ((from - clock.hour + 24) % 24 || 24) * 60 - clock.minute

  for (let minute = Math.max(1, rough - 120); minute < 48 * 60; minute += 1) {
    const candidate = new Date(start.getTime() + minute * 60_000)
    const local = localClock(candidate, owner.timeZone)

    if (
      (target ? local.day === target : local.day > clock.day) &&
      local.hour >= from &&
      withinActiveHours(local, owner.activeHours)
    )
      return candidate
  }

  return new Date(now.getTime() + 3_600_000)
}

export function policy(
  owner: OwnerSettings,
  row: StoredReport,
  last: StoredReport | undefined,
  now: Date,
  feedback = false,
): DeliveryKind | 'suppress' | 'defer' {
  if (row.manual) return 'manual'
  const age = last?.deliveredAt ? now.getTime() - last.deliveredAt.getTime() : Infinity
  const transition = row.change === 'worse' || row.change === 'resolved'

  if (row.priority === 'urgent') {
    if (last?.priority === 'urgent') {
      if (row.fingerprint === last.fingerprint || !row.change) return 'suppress'
      if (age < URGENT_REPEAT_MS && (!transition || row.change === last.change)) return 'suppress'
    }
    if (!feedback || transition) return 'urgent'
  }
  const clock = localClock(now, owner.timeZone)

  if (!withinActiveHours(clock, owner.activeHours)) return 'defer'
  if (row.kind === 'goal' || row.kind === 'watch') return 'receipt'
  const spent = owner.budget?.day === clock.day ? owner.budget.spent : 0

  if (
    row.forBriefing ||
    row.priority === 'digest' ||
    row.kind === 'reminder' ||
    !withinActiveHours(localClock(row.createdAt, owner.timeZone), owner.activeHours)
  ) {
    return owner.briefingDay === clock.day ? 'defer' : 'digest'
  }
  if (spent >= NORMAL_DAILY_BUDGET || (!row.change && age < NORMAL_TOPIC_MS)) return 'defer'

  return 'normal'
}

export function formatBriefing(
  items: { row: StoredReport; name: string }[],
  kind: DeliveryKind,
  locale: string,
) {
  const id = /^id\b/i.test(locale)
  const prefixes = {
    goal: id ? 'Memulai Goal' : 'Started a Goal',
    watch: id ? 'Mulai memantau' : 'Started watching',
    reminder: id ? 'Menunggu jawabanmu' : 'Waiting for your input',
    finding: '',
    legacy: '',
  }
  const lines = items.map(({ row, name }, index) => {
    const prefix = prefixes[row.kind]
    const label = name
      .replace(/[\p{Cc}\p{Cf}<>*_[\]`]/gu, ' ')
      .trim()
      .slice(0, 120)
    const number = items.length > 1 ? `${String(index + 1)}. ` : ''

    const description = [prefix, row.summary].filter(Boolean).join(' — ')

    return `${number}**${label}** · ${description}`
  })
  let heading = ''

  if (kind === 'digest') heading = id ? 'Ringkasan hari ini' : 'Your daily briefing'
  if (kind === 'urgent') heading = id ? 'Peringatan dari Bot' : 'Relayed alert'

  return [heading, ...lines].filter(Boolean).join('\n\n')
}
