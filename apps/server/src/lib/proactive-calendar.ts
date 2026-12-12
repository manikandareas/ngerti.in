// Meetings starting soon, polled every 15 minutes from Google Calendar accounts
// connected through Composio, as proactive signals. Also runs the daily Gmail
// trigger reconcile.
import { localClock, withinActiveHours } from '@/lib/agent/proactive'
import { recordProactiveSignal } from '@/lib/agent/proactive-signals'
import { composioIdentity } from '@/lib/composio-connectors'
import { logError } from '@/lib/observability'
import { executeComposioTool } from '@/lib/personal-credentials/composio'

import { ownerKey, proactiveOwners } from './agent/chief-store'
import {
  composioAccounts,
  mailSignalsEnabled,
  oneLine,
  receivingBot,
  reconcileMailTriggers,
} from './proactive-mail'

import type { ComposioAccount } from './proactive-mail'

const CALENDAR_SWEEP_MS = 15 * 60_000
const RECONCILE_MS = 24 * 60 * 60_000
// Meetings starting this far ahead get one signal; the 15-minute sweep sees each once.
const MEETING_WINDOW_MIN = { from: 25, until: 40 }

type CalendarEvent = {
  id?: string
  summary?: string
  status?: string
  start?: { dateTime?: string }
  description?: string
  attachments?: unknown[]
  attendees?: { self?: boolean; resource?: boolean }[]
}

/** Events worth a heads-up: a timed meeting 25–40 min away with other people or material. */
export function meetingsSoon(events: CalendarEvent[], now: Date) {
  return events.flatMap((event) => {
    const start = new Date(event.start?.dateTime ?? Number.NaN)
    const minutes = (start.getTime() - now.getTime()) / 60_000
    const others = (event.attendees ?? []).filter((a) => !a.self && !a.resource).length
    const material = Boolean(event.description?.trim()) || Boolean(event.attachments?.length)
    // NaN (an all-day event has no dateTime) is never in the window.
    const soon = minutes >= MEETING_WINDOW_MIN.from && minutes < MEETING_WINDOW_MIN.until

    if (!event.id || event.status === 'cancelled' || !soon || (!others && !material)) return []

    return [{ id: event.id, title: oneLine(event.summary, 120) || '(untitled)', start, others }]
  })
}

const pad = (n: number) => String(n).padStart(2, '0')

function meetingSummary(meeting: { title: string; others: number }, clock: { hour: number; minute: number }) {
  const people = meeting.others === 1 ? '1 other attendee' : `${String(meeting.others)} other attendees`

  return `Meeting "${meeting.title}" starts at ${pad(clock.hour)}:${pad(clock.minute)} (${people})`
}

async function sweepCalendarAccount(account: ComposioAccount, now: Date) {
  // A connection may have been revoked while an earlier account was polled.
  const active = await composioAccounts({
    toolkit: 'googlecalendar',
    teamId: account.teamId,
    accountId: account.accountId,
  })
  const current = active.find(
    (row) =>
      row._id.equals(account._id) && row.source === account.source && row.userId === account.userId,
  )

  if (!current) return
  const receiver = await receivingBot(current)

  if (!receiver) return
  const owner = await proactiveOwners().findOne({
    _id: ownerKey({ teamId: account.teamId, ownerId: receiver.bot.userId }),
    deliveryVersion: 2,
  })

  if (!owner || !mailSignalsEnabled()) return
  const result = await executeComposioTool({
    tool: 'GOOGLECALENDAR_EVENTS_LIST',
    connectedAccountId: account.accountId,
    composioUserId: composioIdentity(account.teamId, account.userId),
    arguments: {
      calendarId: 'primary',
      timeMin: now.toISOString(),
      timeMax: new Date(now.getTime() + 60 * 60_000).toISOString(),
      singleEvents: true,
      orderBy: 'startTime',
    },
  })

  if (!result.successful) return
  const data = result.data as { items?: CalendarEvent[]; events?: CalendarEvent[] } | null
  const hours = owner.activeHours

  for (const meeting of meetingsSoon(data?.items ?? data?.events ?? [], now)) {
    const clock = localClock(meeting.start, owner.timeZone)

    if (hours && !withinActiveHours(clock, hours)) continue
    await recordProactiveSignal({
      teamId: account.teamId,
      ownerId: receiver.bot.userId,
      sessionId: receiver.bot.sessionId,
      kind: 'meeting_soon',
      severity: 'info',
      topicKey: `meeting:${meeting.id}`,
      summary: meetingSummary(meeting, clock),
      ref: { type: 'event', id: meeting.id },
      accountRef: {
        id: account._id.toHexString(),
        source: account.source,
        accountId: account.accountId,
      },
      dedupeKey: `meeting:${account.accountId}:${meeting.id}:${meeting.start.toISOString()}`,
      match: { title: meeting.title },
    })
  }
}

export async function sweepMeetings(now = new Date()) {
  if (!mailSignalsEnabled()) return
  for (const account of await composioAccounts({ toolkit: 'googlecalendar' })) {
    await sweepCalendarAccount(account, now).catch((error: unknown) => {
      logError('agent.proactive.calendar_sweep_failed', error, { source: account.source })
    })
  }
}

const run = (name: string, job: () => Promise<void>) => () => {
  job().catch((error: unknown) => {
    logError(name, error)
  })
}

/**
 * Every replica sweeps: signals dedupe, so a second sweep only costs API calls.
 * shortcut: one Calendar list per account per replica every 15 min; add a lease when
 * replicas or accounts grow enough for that to matter.
 */
export function startProactiveMailSweeps() {
  if (!mailSignalsEnabled()) return
  const calendar = setInterval(
    run('agent.proactive.calendar_sweep_failed', sweepMeetings),
    CALENDAR_SWEEP_MS,
  )
  const reconcile = setInterval(
    run('agent.proactive.mail_reconcile_failed', reconcileMailTriggers),
    RECONCILE_MS,
  )

  calendar.unref()
  reconcile.unref()
  setTimeout(run('agent.proactive.mail_reconcile_failed', reconcileMailTriggers), 60_000).unref()

}
