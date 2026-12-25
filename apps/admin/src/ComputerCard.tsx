import { IntervalsTable, PendingList, SupplierReport } from './ComputerIntervals'
import {
  alignmentLabel,
  cleanupLabel,
  freshnessLabel,
  hasFleetAlert,
  issueLabel,
  leaseSourceLabel,
  leaseStateLabel,
  observedStateLabel,
  refusalLabel,
  retentionLabel,
} from './fleet-labels'
import { Facts, Link, Panel, Pill, duration, human, stamp, suffix, teamName } from './ui'

import type { Computer } from './api'
import type { Desk } from './ui'

function formatOverdue(value: string | undefined, overdue: boolean, fallback = '—') {
  if (!value) return overdue ? 'Overdue' : fallback
  return stamp(value) + (overdue ? ' · Overdue' : '')
}

function leaseSummary(m: Computer) {
  const lease = m.lastLease
  if (!lease) return 'No lease recorded'
  const parts = [leaseStateLabel(lease.state), 'Gen ' + lease.generation]
  const src = leaseSourceLabel(lease.source)
  if (src) parts.push(src)
  if (lease.expired) parts.push('Expired')
  const refusal = refusalLabel(lease.refusal)
  if (refusal) parts.push(refusal)
  return parts.join(' · ')
}

function workerSummary(m: Computer) {
  const worker = m.worker ?? m.lastLease?.worker
  if (!worker) return 'No lease'
  const drained = m.worker ? m.drained : Boolean(m.lastLease?.drained)
  return worker.slice(0, 10) + (drained ? ' · Draining' : '') + (m.worker ? '' : ' · Last')
}

function deadlineNotes(m: Computer) {
  const notes: string[] = []
  if (m.deadlines.setupOverdue) notes.push('Setup deadline exceeded')
  if (m.deadlines.idleOverdue) notes.push('Idle deadline exceeded')
  if (m.deadlines.hardStopOverdue) notes.push('Hard stop exceeded')
  if (m.deadlines.cutoffOverdue) notes.push('Billing cutoff overdue')
  if (m.deadlines.cleanupOverdue) notes.push('Cleanup overdue')
  return notes
}

export function ComputerCard({ m, desk }: { m: Computer; desk: Desk }) {
  const { review, navigate } = desk
  const { teamId, generation } = m
  const target = { teamId, generation, allocationId: m.id }
  const label = teamName(teamId) + ' · Computer ' + suffix(m.id) + ' · Gen ' + generation
  const initial = m.quarantined ? 'Quarantined' : human(m.state)
  const alert = hasFleetAlert(m)
  const notes = deadlineNotes(m)
  const idleText = m.idleUntil
    ? formatOverdue(m.idleUntil, m.deadlines.idleOverdue)
    : m.state === 'ready' || m.state === 'running'
      ? 'Unreported'
      : '—'
  const retentionText =
    retentionLabel(m.retentionState) + (m.retention ? ' · Until ' + stamp(m.retention) : '')
  const cleanupText =
    cleanupLabel(m.cleanup.state) +
    (m.cleanup.after ? ' · ' + stamp(m.cleanup.after) : '') +
    (m.cleanup.attempts > 0 ? ' · ' + m.cleanup.attempts + ' tries' : '')

  return (
    <Panel
      title={label}
      aside={
        <div className="flex flex-wrap gap-2 items-center">
          {m.stateAlignment === 'drift' && <Pill value="drift" label="State drift" />}
          {m.issue && <Pill value="failed" label={issueLabel(m.issue)} />}
          <Pill value={m.quarantined ? 'quarantined' : m.state} />
        </div>
      }
    >
      {(alert || m.incidents.length > 0) && (
        <div className="padded">
          <div className="callout flex flex-wrap items-center justify-between gap-2">
            <span>
              {[
                m.issue ? issueLabel(m.issue) : '',
                m.stateAlignment === 'drift' ? 'Allocation and observed state differ' : '',
                m.cleanup.state === 'failed' ? 'Cleanup failed' : '',
                ...notes,
              ]
                .filter(Boolean)
                .join(' · ') || 'Active fleet incident'}
            </span>
            {m.incidents.length > 0 && (
              <div className="flex flex-wrap gap-3">
                {m.incidents.map((inc) => (
                  <Link key={inc.ref} onClick={() => navigate('Incidents', teamId, inc.ref)}>
                    <code>{inc.ref}</code> · {human(inc.kind)}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <div className="split facts-pair">
        <Facts
          rows={[
            ['Member', suffix(m.userId)],
            ['Generation', 'Gen ' + m.generation + ' · Rev ' + m.revision],
            ['Allocation state', human(m.state) + ' · Target ' + human(m.desired)],
            [
              'Observed state',
              <span className="inline-flex flex-wrap items-center justify-end gap-2">
                <span>{observedStateLabel(m.observedState)}</span>
                <Pill value={m.stateAlignment} label={alignmentLabel(m.stateAlignment)} />
              </span>,
            ],
            [
              'Inventory scan',
              <span className="inline-flex flex-wrap items-center justify-end gap-2">
                <span>{stamp(m.lastInventoryAt)}</span>
                <Pill value={m.freshness} label={freshnessLabel(m.freshness)} />
              </span>,
            ],
            ['Last confirmed', stamp(m.lastSeen)],
            ['Disk and retention', retentionText],
            ['Cleanup', cleanupText],
            ['Model payer', human(m.payer)],
          ]}
        />
        <Facts
          rows={[
            ['Last lease', leaseSummary(m)],
            ['Worker', workerSummary(m)],
            [
              'Lease ends',
              m.lastLease ? formatOverdue(m.lastLease.expiresAt, m.lastLease.expired) : '—',
            ],
            ['Last run activity', stamp(m.lastActivity)],
            ['Idle deadline', idleText],
            [
              m.state === 'provisioning' || m.deadlines.setupOverdue
                ? 'Setup deadline'
                : 'Hard stop',
              m.state === 'provisioning' || m.deadlines.setupOverdue
                ? formatOverdue(m.deadline, m.deadlines.setupOverdue)
                : formatOverdue(m.hardStop, m.deadlines.hardStopOverdue),
            ],
            ['Billing cutoff', formatOverdue(m.cutoff, m.deadlines.cutoffOverdue)],
            ['Stop confirmed', stamp(m.stopped)],
            [
              'Current interval',
              (m.customerSeconds === undefined ? 'Pending' : duration(m.customerSeconds)) +
                ' billable · ' +
                (m.supplierSeconds === undefined ? 'Pending' : duration(m.supplierSeconds)) +
                ' supplier',
            ],
          ]}
        />
      </div>
      <PendingList items={m.pending} />
      <IntervalsTable intervals={m.intervals} />
      <SupplierReport usage={m.supplierUsage} />
      <div className="action-bar">
        <div className="flex flex-wrap gap-x-4 gap-y-2">
          <Link onClick={() => navigate('Customers', teamId)}>View customer</Link>
          <Link onClick={() => navigate('Billing', teamId)}>Billing</Link>
          <Link onClick={() => navigate('Settings', teamId)}>Contain</Link>
        </div>
        <div className="flex flex-wrap gap-2">
          {m.actions.canDrain && m.worker && (
            <button
              onClick={() =>
                review({
                  title: 'Drain worker',
                  target: label + ' · Worker ' + m.worker!.slice(0, 10),
                  before: 'Accepting runs',
                  after: 'Draining',
                  impact:
                    'Refuse new runs on this worker across all teams. The current run can finish.',
                  command: { action: 'drain', ...target, worker: m.worker! },
                })
              }
            >
              Drain worker
            </button>
          )}
          {m.actions.canPause && (
            <button
              onClick={() =>
                review({
                  title: 'Pause Computer',
                  target: label,
                  before: initial,
                  after: 'Pause requested',
                  impact:
                    'Stop this generation and settle actual usage after supplier confirmation. The disk is retained.',
                  command: { action: 'pause', ...target },
                })
              }
            >
              Pause
            </button>
          )}
          {m.quarantined ? (
            <button
              disabled={!m.actions.canRelease}
              title={
                m.actions.canRelease
                  ? undefined
                  : 'Requires confirmed pause, retained disk and no pending confirmations.'
              }
              onClick={() =>
                review({
                  title: 'Release quarantine',
                  target: label,
                  before: initial,
                  after: 'Paused',
                  impact: 'Only the customer can request the next start.',
                  command: { action: 'release', ...target, reconciled: true },
                })
              }
            >
              Release quarantine
            </button>
          ) : (
            <button
              className="stop"
              onClick={() =>
                review({
                  title: 'Quarantine Computer',
                  target: label,
                  before: initial,
                  after: 'Quarantined',
                  impact:
                    'Request a stop and prevent resume until the stop and retained disk have been verified.',
                  command: { action: 'quarantine', ...target },
                })
              }
            >
              Quarantine
            </button>
          )}
        </div>
      </div>
    </Panel>
  )
}
