import { useState } from 'react'
import { ArrowUpRight01Icon, CheckmarkCircle02Icon } from '@hugeicons/core-free-icons'
import {
  Empty,
  Icon,
  Link,
  Panel,
  Pill,
  Table,
  count,
  credits,
  human,
  money,
  stamp,
  teamName,
} from './ui'
import type { Desk } from './ui'
import type { Dashboard, CaseRow } from './api'

const dayName = (day: string) =>
  new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
function Activity({ rows }: { rows: Dashboard['overview']['trend'] }) {
  const [selected, setSelected] = useState<number>()
  const max = Math.max(4, ...rows.map((r) => r.completed + r.failed))
  const top = 4 * Math.ceil(max / 4)
  const selectedDay = selected === undefined ? undefined : rows[selected]
  const total = rows.reduce((n, r) => n + r.completed, 0)
  const failures = rows.reduce((n, r) => n + r.failed, 0)
  const latest = rows.at(-1)!
  return (
    <Panel
      title="Run activity"
      aside={<span className="subtle">Daily · UTC</span>}
      className="activity"
    >
      <div className="legend">
        <span>
          <i />
          {count(total)} completed
        </span>
        <span>
          <i />
          {count(failures)} failed starts
        </span>
      </div>
      <div className="plot">
        <div className="ticks">
          {[4, 3, 2, 1, 0].map((v) => (
            <span key={v}>{count((top * v) / 4)}</span>
          ))}
        </div>
        <div className="bars" onMouseLeave={() => setSelected(undefined)}>
          {rows.map((r, i) => (
            <button
              key={r.day}
              aria-label={
                dayName(r.day) + ', ' + r.completed + ' completed, ' + r.failed + ' failed starts'
              }
              onFocus={() => setSelected(i)}
              onBlur={() => setSelected(undefined)}
              onMouseEnter={() => setSelected(i)}
              onClick={() => setSelected(i)}
            >
              <svg viewBox="0 0 32 160" preserveAspectRatio="none" aria-hidden="true">
                <rect
                  x="4"
                  width="24"
                  y={160 - ((r.completed + r.failed) / top) * 160}
                  height={((r.completed + r.failed) / top) * 160}
                  rx="2.5"
                  className="bar-fail"
                />
                <rect
                  x="4"
                  width="24"
                  y={160 - (r.completed / top) * 160}
                  height={(r.completed / top) * 160}
                  rx="2.5"
                  className="bar-success"
                />
              </svg>
            </button>
          ))}
          {!total && !failures && <span className="no-runs">No runs in this period</span>}
        </div>
      </div>
      <div className="axis">
        <span>{dayName(rows[0]!.day)}</span>
        <span>
          {selectedDay
            ? dayName(selectedDay.day) +
              ' · ' +
              selectedDay.completed +
              ' completed, ' +
              selectedDay.failed +
              ' failed'
            : ''}
        </span>
        <span>{dayName(latest.day)}</span>
      </div>
    </Panel>
  )
}

function Capacity({ desk }: { desk: Desk }) {
  const o = desk.data.overview
  const free = Math.max(0, o.capacity - o.claimed)
  return (
    <Panel
      title="Fleet capacity"
      aside={<Link onClick={() => desk.navigate('Cloud Computers')}>Fleet</Link>}
      className="capacity"
    >
      <div className="padded">
        <div className="flex items-baseline gap-2">
          <b className="metric">{free}</b>
          <p>of {o.capacity} available</p>
        </div>
        <div className="segments" aria-hidden>
          {Array.from({ length: o.capacity }, (_, i) => (
            <i key={i} className={i < o.claimed ? 'occupied' : ''} />
          ))}
        </div>
        <small>Across all teams</small>
      </div>
      <div className="rows">
        <div>
          <span>Retained disks</span>
          <strong>{o.retained}</strong>
        </div>
        <div>
          <span>State drift or issues</span>
          <strong>{o.drifted}</strong>
        </div>
        <div>
          <span>Pending stops</span>
          <strong>{o.pendingStops}</strong>
        </div>
        <div>
          <span>Cleanup pending</span>
          <strong>{o.cleanupPending}</strong>
        </div>
        <div>
          <span>Unmatched machines</span>
          <strong>{o.unmatched}</strong>
        </div>
        <div>
          <span>Overdue stops</span>
          <strong>{o.overdue}</strong>
        </div>
        <div>
          <span>Inventory scan</span>
          <strong>
            {o.lastInventoryAt
              ? stamp(o.lastInventoryAt) +
                (o.staleInventory ? ' · ' + o.staleInventory + ' stale' : '')
              : 'Not scanned'}
          </strong>
        </div>
      </div>
    </Panel>
  )
}
export function CaseList({ rows, open }: { rows: CaseRow[]; open: (item: CaseRow) => void }) {
  if (!rows.length) return <Empty ok>No incidents in this view.</Empty>
  return (
    <Table labels={['Issue', 'Scope', 'Reference', 'Reported', 'Status']}>
      {rows.map((row) => (
        <tr key={row.ref}>
          <td>
            <button className="row-link" onClick={() => open(row)}>
              {row.notices.some((n) => n.state === 'failed')
                ? 'Notification failed'
                : human(row.kind)}
              <Icon i={ArrowUpRight01Icon} size={15} />
            </button>
          </td>
          <td>{row.teamId ? teamName(row.teamId) : 'All teams'}</td>
          <td>
            <code>{row.ref}</code>
          </td>
          <td>{stamp(row.at)}</td>
          <td>
            <Pill value={row.state} />
          </td>
        </tr>
      ))}
    </Table>
  )
}
export function Overview({ desk }: { desk: Desk }) {
  const { data, navigate } = desk
  const o = data.overview
  const rows = data.cases.filter((c) => c.state !== 'resolved').slice(0, 5)
  return (
    <>
      <section className="metrics">
        <button onClick={() => navigate('Customers')}>
          <span>Signups</span>
          <b>{count(o.signups)}</b>
        </button>
        <button onClick={() => navigate('Customers')}>
          <span>Active teams</span>
          <b>{count(o.activeTeams)}</b>
        </button>
        <button onClick={() => navigate('Cloud Computers')}>
          <span>Successful first runs</span>
          <b>{count(o.firstRuns)}</b>
        </button>
        <button onClick={() => navigate('Incidents')}>
          <span>Open incidents</span>
          <b>
            {o.openCases}
            {o.openCases === 0 && <Icon i={CheckmarkCircle02Icon} size={19} />}
          </b>
        </button>
      </section>
      <div className="split">
        <Activity rows={o.trend} />
        <Capacity desk={desk} />
      </div>
      <Panel
        title="Needs attention"
        aside={<Link onClick={() => navigate('Incidents')}>All incidents</Link>}
      >
        <CaseList rows={rows} open={(c) => navigate('Incidents', c.teamId, c.ref)} />
      </Panel>
      <Panel
        title="Usage and cost"
        aside={<Link onClick={() => navigate('Billing')}>Billing</Link>}
      >
        <div className="rows">
          <div>
            <span>AI credits used, net of corrections</span>
            <strong>{credits(o.used)}</strong>
          </div>
          <div>
            <span>Unsettled reservations</span>
            <strong>{count(o.unsettled)}</strong>
          </div>
          <div>
            <span>Reported AI supplier cost</span>
            <strong>{money(o.supplierNanoUsd)}</strong>
          </div>
          <div>
            <span>Pilot headroom · All teams</span>
            <span>
              {data.budget.status === 'unconfigured'
                ? 'No ceiling configured'
                : data.budget.status === 'outside_window'
                  ? 'Outside budget window'
                  : 'AI ' +
                    money(data.budget.ai.remaining) +
                    ' · Computers ' +
                    money(data.budget.computer.remaining)}
            </span>
          </div>
        </div>
      </Panel>
    </>
  )
}
