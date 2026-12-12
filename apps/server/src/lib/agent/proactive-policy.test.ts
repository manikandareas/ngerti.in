import { describe, expect, test } from 'bun:test'

import { formatBriefing, nextOpening, policy } from './proactive-policy'
import { newReport, safeSummary } from './proactive-reports'

import type { OwnerSettings } from './chief-store'
import type { StoredReport } from './proactive-store'

const owner: OwnerSettings = {
  _id: 'workspace:owner',
  teamId: 'workspace',
  ownerId: 'owner',
  revision: 1,
  chiefRevision: 1,
  status: 'setup',
  deliveryVersion: 2,
  timeZone: 'Asia/Makassar',
  zoneSource: 'owner',
  activeHours: { from: 8, until: 21 },
  locale: 'id',
}
const night = new Date('2026-12-11T18:00:00Z')
const morning = new Date('2026-12-12T00:00:00Z')
const finding = (patch: Partial<StoredReport> = {}): StoredReport => ({
  ...newReport(
    { ...owner, sessionId: 'maya' },
    'run',
    'run',
    'finding',
    {
      topic_key: 'checkout',
      summary: 'Checkout is down',
      priority: 'urgent',
    },
    {},
    night,
  ),
  ...patch,
})

describe('owner communication policy', () => {
  test('manual checks bypass quiet hours and exhausted budgets, while normal work waits', () => {
    const spent = { ...owner, budget: { day: '2026-12-12', spent: 3 } }
    const normal = finding({ priority: 'normal', createdAt: morning })

    expect(policy(spent, normal, undefined, morning)).toBe('defer')
    expect(policy(spent, { ...normal, manual: true }, undefined, night)).toBe('manual')
    expect(policy(spent, finding(), undefined, night)).toBe('urgent')
    expect(policy(spent, finding({ priority: 'normal' }), undefined, morning)).toBe('digest')
    expect(
      policy(
        { ...spent, briefingDay: '2026-12-12' },
        finding({ priority: 'digest' }),
        undefined,
        morning,
      ),
    ).toBe('defer')
  })

  test('an alert is demoted by feedback, except for a real change of incident state', () => {
    const prior = finding({ deliveredAt: new Date(+night - 60_000) })

    expect(policy(owner, finding(), prior, night)).toBe('suppress')
    expect(policy(owner, finding({ change: 'worse' }), prior, night)).toBe('suppress')
    expect(policy(owner, finding(), undefined, night, true)).toBe('defer')
    for (const change of ['worse', 'resolved'] as const) {
      expect(policy(owner, finding({ change, fingerprint: 'changed' }), prior, night, true)).toBe(
        'urgent',
      )
    }
    expect(
      policy(owner, finding({ change: 'new_info', fingerprint: 'changed' }), prior, night),
    ).toBe('suppress')
  })

  test('the next opening respects wrapped hours and skipped or repeated local hours', () => {
    expect(nextOpening(owner, night)).toEqual(morning)
    expect(nextOpening({ ...owner, activeHours: { from: 22, until: 6 } }, night)).toEqual(
      new Date('2026-12-12T14:00:00Z'),
    )
    const zone = { timeZone: 'America/New_York', activeHours: { from: 2, until: 20 } }

    expect(nextOpening(zone, new Date('2026-03-08T06:30:59Z'))).toEqual(
      new Date('2026-03-08T07:00:00Z'),
    )
    expect(
      nextOpening(
        { ...zone, activeHours: { from: 1, until: 20 } },
        new Date('2026-11-01T04:59:00Z'),
      ),
    ).toEqual(new Date('2026-11-01T05:00:00Z'))
  })

  test('the local formatter attributes each item and strips unsafe links from data', async () => {
    const summary = await safeSummary('Check\ncheckout https://private.example.test/with-token')

    expect(summary).toBe('Check checkout')
    const body = formatBriefing(
      [
        { row: finding({ summary }), name: '**Maya**' },
        { row: finding({ kind: 'watch', summary: 'Paid invoices' }), name: 'Luna' },
      ],
      'digest',
      'id-ID',
    )

    expect(body).toBe(
      'Ringkasan hari ini\n\n1. **Maya** · Check checkout\n\n2. **Luna** · Mulai memantau — Paid invoices',
    )
  })
})
