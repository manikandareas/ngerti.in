import { useState } from 'react'
import { CaseList } from './Overview'
import { Facts, Link, Panel, Pill, human, stamp, suffix, teamName } from './ui'
import type { Desk } from './ui'
import type { CaseRow } from './api'

export { Computers } from './Computers'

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
