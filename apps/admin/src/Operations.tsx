import { useState } from 'react'
import { CaseList } from './Overview'
import { Empty, Facts, Link, Panel, Pill, duration, human, stamp, suffix, teamName } from './ui'
import type { Desk } from './ui'
import type { CaseRow, Computer } from './api'

function Machine({ m, desk }: { m: Computer; desk: Desk }) {
  const { review, navigate } = desk
  const { teamId, generation } = m
  const target = { teamId, generation, allocationId: m.id }
  const label = teamName(teamId) + ' · Computer ' + suffix(m.id) + ' · Gen ' + generation
  const initial = m.quarantined ? 'Quarantined' : human(m.state)
  return (
    <Panel title={label} aside={<Pill value={m.quarantined ? 'quarantined' : m.state} />}>
      <div className="split facts-pair">
        <Facts
          rows={[
            ['Member', suffix(m.userId)],
            ['State', human(m.state) + ' · Target ' + m.desired],
            ['Requested', stamp(m.requested)],
            ['Last confirmed', stamp(m.lastSeen)],
            ['Last run activity', stamp(m.lastActivity)],
            ['Retain until', stamp(m.retention)],
            ['Model payer', human(m.payer)],
            ['Disk', m.disk ? 'Retained · Sync unverified' : 'No receipt'],
          ]}
        />
        <Facts
          rows={[
            [
              'Worker',
              m.worker
                ? m.worker.slice(0, 10) + (m.drained ? ' · Draining' : '')
                : 'No active lease',
            ],
            ['Lease ends', stamp(m.lease)],
            ['Idle deadline', m.state === 'ready' ? 'Unreported' : '—'],
            [
              m.state === 'provisioning' ? 'Setup deadline' : 'Hard stop',
              stamp(m.state === 'provisioning' ? m.deadline : m.hardStop),
            ],
            ['Billing cutoff', stamp(m.cutoff)],
            ['Stop confirmed', stamp(m.stopped)],
            [
              'Billable time',
              m.customerSeconds === undefined ? 'Pending' : duration(m.customerSeconds),
            ],
            [
              'Supplier time',
              m.supplierSeconds === undefined ? 'Pending' : duration(m.supplierSeconds),
            ],
          ]}
        />
      </div>
      <div className="action-bar">
        <Link onClick={() => navigate('Customers', teamId)}>View customer</Link>
        <div className="flex flex-wrap gap-2">
          {m.worker && !m.drained && (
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
          {m.desired === 'running' && (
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
              disabled={m.state !== 'paused'}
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

export function Computers({ desk }: { desk: Desk }) {
  const { data } = desk
  const [filter, setFilter] = useState('all')
  const affected = data.cases.find((r) => r.ref === desk.caseRef)
  const scoped = affected?.allocationId
    ? data.computers.filter(
        (m) => m.id === affected.allocationId && m.generation === affected.generation,
      )
    : data.computers
  if (affected?.allocationId && !scoped.length) {
    const interval = affected.interval
    return (
      <Panel
        title={'Computer ' + suffix(affected.allocationId) + ' · Gen ' + affected.generation}
        aside={<small>Historical record</small>}
      >
        <div className="padded">
          This case refers to a previous generation. Clear the case to review current Computers.
        </div>
        {interval && (
          <Facts
            rows={[
              ['Requested', stamp(interval.requested)],
              ['Billing cutoff', stamp(interval.cutoff)],
              ['Stop confirmed', stamp(interval.stopped)],
              [
                'Billable time',
                interval.customerSeconds === undefined
                  ? 'Pending'
                  : duration(interval.customerSeconds),
              ],
              [
                'Supplier time',
                interval.supplierSeconds === undefined
                  ? 'Pending'
                  : duration(interval.supplierSeconds),
              ],
            ]}
          />
        )}
      </Panel>
    )
  }
  const list = scoped.filter(
    (c) =>
      filter === 'all' ||
      (filter === 'pending'
        ? ['pausing', 'unknown', 'cleanup_pending'].includes(c.state)
        : filter === 'quarantined'
          ? c.quarantined
          : c.state === filter),
  )
  return (
    <>
      <div className="toolbar">
        <label>
          Show
          <select className="compact" value={filter} onChange={(e) => setFilter(e.target.value)}>
            {['all', 'running', 'paused', 'pending', 'quarantined'].map((v) => (
              <option key={v} value={v}>
                {human(v)}
              </option>
            ))}
          </select>
        </label>
        <span>
          {list.length} {list.length === 1 ? 'Computer' : 'Computers'} · {data.overview.overdue}{' '}
          overdue stops
        </span>
      </div>
      {list.length ? (
        list.map((m) => <Machine key={m.id} m={m} desk={desk} />)
      ) : (
        <Panel title="Computers">
          <Empty>No matching Computers.</Empty>
        </Panel>
      )}
    </>
  )
}

function Incident({ row, desk }: { row: CaseRow; desk: Desk }) {
  const { navigate, review } = desk
  const [next, setNext] = useState<
    'review_balance' | 'monitor' | 'contact_customer' | 'resume_next_run'
  >('review_balance')
  const rotationConfirmed =
    row.kind === 'rotation_requested' &&
    desk.data.credential.ref === row.ref &&
    desk.data.credential.state === 'confirmed'
  const target = (row.teamId ? teamName(row.teamId) : 'All teams') + ' · ' + row.ref
  const details: [string, string][] = [
    ['Reported', stamp(row.at)],
    ['Scope', row.teamId ? teamName(row.teamId) : 'All teams'],
  ]
  if (row.userId) details.push(['Member', suffix(row.userId)])
  if (row.trigger)
    details.push(['Trigger', human(row.trigger)], ['Last success', stamp(row.lastSuccess)])
  if (row.reason) details.push(['Reason', human(row.reason)])
  if (row.allocationId)
    details.push(['Computer', suffix(row.allocationId) + ' · Generation ' + row.generation])
  if (row.operation) details.push(['Operation', row.operation])
  if (row.next) details.push(['Next action', human(row.next)])
  function update(resolve: boolean) {
    const after = resolve ? 'Resolved' : human(next)
    review({
      title: resolve ? 'Resolve incident' : 'Acknowledge incident',
      target,
      caseRef: row.ref,
      before: human(row.state),
      after,
      impact: 'Record the decision only. This does not replay work or send a customer message.',
      command: {
        action: 'incident',
        teamId: row.teamId,
        ref: row.ref,
        caseRevision: row.revision,
        state: resolve ? 'resolved' : 'acknowledged',
        next: resolve ? 'reconciled' : next,
      },
    })
  }
  return (
    <Panel title={human(row.kind)} aside={<Pill value={row.state} />}>
      <div className="split facts-pair">
        <Facts rows={details} />
        <div className="padded space-y-4">
          <code>{row.ref}</code>
          {row.notices.length > 0 && (
            <div className="space-y-2">
              {row.notices.map((n) => (
                <div className="flex flex-wrap gap-2 items-center" key={n.kind}>
                  <strong>{human(n.kind)}</strong>
                  <Pill value={n.state} />
                  <small>{stamp(n.at)}</small>
                </div>
              ))}
            </div>
          )}
          {row.kind === 'routine_blocked' && (
            <p>
              The Routine was paused before a paid wake. The customer can review their allowance and
              enable the next run.
            </p>
          )}
          {row.kind === 'rotation_requested' && (
            <p>
              {row.state === 'resolved' || rotationConfirmed
                ? 'The secret manager confirmed rotation.'
                : 'Waiting for confirmation from the secret manager. Manual closure is disabled.'}
            </p>
          )}
          {row.teamId && (
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              <Link onClick={() => navigate('Customers')}>Customer</Link>
              <Link onClick={() => navigate('AI & Credits')}>Credits</Link>
              <Link onClick={() => navigate('Cloud Computers')}>Computers</Link>
              <Link onClick={() => navigate('Billing')}>Billing</Link>
              <Link onClick={() => navigate('Settings')}>Contain</Link>
            </div>
          )}
        </div>
      </div>
      {row.state !== 'resolved' && (
        <div className="action-bar">
          <select
            aria-label="Next action"
            className="compact"
            value={next}
            onChange={(e) => setNext(e.target.value as typeof next)}
          >
            <option value="review_balance">Review balance</option>
            <option value="monitor">Monitor status</option>
            <option value="contact_customer">Contact customer</option>
            <option value="resume_next_run">Customer to resume</option>
          </select>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => update(false)}>
              {row.state === 'open' ? 'Acknowledge' : 'Update action'}
            </button>
            {row.state === 'acknowledged' &&
              row.kind !== 'billing_review' &&
              (row.kind !== 'rotation_requested' || rotationConfirmed) && (
                <button className="primary" onClick={() => update(true)}>
                  Resolve
                </button>
              )}
          </div>
        </div>
      )}
    </Panel>
  )
}
export function Incidents({ desk }: { desk: Desk }) {
  const { data, caseRef, navigate } = desk
  const { query, filter } = desk
  const state = query.caseState ?? 'active'
  const selected = data.cases.find((c) => c.ref === caseRef)
  const rows = data.cases.filter(
    (c) =>
      state === 'all' || (state === 'active' ? c.state !== 'resolved' : c.state === 'resolved'),
  )
  return (
    <>
      {selected && <Incident desk={desk} row={selected} key={selected.ref} />}
      <Panel
        title="Incident queue"
        aside={
          <select
            className="compact"
            aria-label="Filter incidents"
            value={state}
            onChange={(e) =>
              filter({ ...query, caseState: e.target.value as typeof state, beforeCase: undefined })
            }
          >
            <option value="active">Open and acknowledged</option>
            <option value="resolved">Resolved</option>
            <option value="all">All cases</option>
          </select>
        }
      >
        <CaseList
          rows={rows.filter((r) => r.ref !== selected?.ref)}
          open={(c) => navigate('Incidents', c.teamId, c.ref)}
        />
        {(query.beforeCase || data.nextCase) && (
          <div className="action-bar">
            <button
              disabled={!query.beforeCase}
              onClick={() => filter({ ...query, beforeCase: undefined })}
            >
              Latest
            </button>
            <button
              disabled={!data.nextCase}
              onClick={() => filter({ ...query, beforeCase: data.nextCase })}
            >
              Older incidents
            </button>
          </div>
        )}
      </Panel>
    </>
  )
}
