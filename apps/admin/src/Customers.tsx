import { useState } from 'react'
import { Search01Icon } from '@hugeicons/core-free-icons'
import {
  Empty,
  Facts,
  Icon,
  Link,
  Panel,
  Pill,
  Table,
  active,
  credits,
  date,
  duration,
  human,
  stamp,
  suffix,
} from './ui'
import type { Desk } from './ui'
import type { Detail } from './api'

function Suspend({ desk, d, userId }: { desk: Desk; d: Detail; userId?: string }) {
  const [hours, setHours] = useState(24)
  const until = userId ? d.members.find((m) => m.id === userId)?.until : d.controls.until
  const paused = active(until)
  const teamId = d.team.id
  const target = d.team.label + (userId ? ' · Member ' + suffix(userId) : ' · Entire team')
  return (
    <div className="flex items-center gap-2">
      {!paused && (
        <select
          className="compact"
          aria-label={'Suspension duration for ' + target}
          value={hours}
          onChange={(e) => setHours(Number(e.target.value))}
        >
          <option value="1">1 hour</option>
          <option value="24">24 hours</option>
          <option value="168">7 days</option>
          <option value="720">30 days</option>
        </select>
      )}
      <button
        onClick={() =>
          desk.review(
            paused
              ? {
                  title: 'Restore access',
                  target,
                  before: 'Suspended until ' + stamp(until),
                  after: 'Suspension lifted',
                  impact:
                    'No job will restart. Account restrictions and service stops still apply.',
                  command: { action: 'restore', teamId, userId, reconciled: true },
                }
              : {
                  title: 'Suspend access',
                  target,
                  before: 'Active',
                  after: 'Suspended for ' + hours + ' hours',
                  impact:
                    'Block new Cloud work and request a stop for active runs and Computers in this scope.',
                  command: { action: 'suspend', teamId, userId, hours },
                },
          )
        }
      >
        {paused ? 'Restore' : 'Suspend'}
      </button>
    </div>
  )
}

export function Customers({ desk }: { desk: Desk }) {
  const { data, search, navigate } = desk
  const d = data.detail
  if (!d)
    return (
      <Panel
        title={desk.query.lookup ? 'Matching memberships' : 'Recent teams'}
        aside={
          <button onClick={search}>
            <Icon i={Search01Icon} size={16} />
            Find customer
          </button>
        }
      >
        {data.teams.length ? (
          <Table labels={['Organization', 'Members', 'Created', '']}>
            {data.teams.map((t) => (
              <tr key={t.id}>
                <td>
                  <strong>{t.label}</strong>
                </td>
                <td>{t.members}</td>
                <td>{date(t.created)}</td>
                <td>
                  <Link onClick={() => navigate('Customers', t.id)}>Review</Link>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>There are no matching teams.</Empty>
        )}
      </Panel>
    )
  const period = d.periods.find((f) => Date.parse(f.start) <= Date.now() && active(f.end))
  const state = d.legacy
    ? 'legacy'
    : d.suspended || active(d.controls.until)
      ? 'suspended'
      : period
        ? 'active'
        : 'unfunded'
  const b = d.balances.filter((b) => b.periodId === period?.periodId)
  return (
    <>
      <div className="split">
        <Panel title={d.team.label} aside={<Pill value={state} />}>
          <Facts
            rows={[
              ['Created', date(d.team.created)],
              ['Plan', period ? 'Personal v1 · Manual' : 'No current allowance'],
              ['Period ends', stamp(period?.end)],
              ['Billing contact', d.contactId ? 'Member ' + suffix(d.contactId) : 'Unassigned'],
              ['Assigned seat', d.seat ? 'Member ' + suffix(d.seat) : 'Unassigned'],
            ]}
          />
          <div className="action-bar">
            <span>
              {active(d.controls.until) ? 'Until ' + stamp(d.controls.until) : 'Team access'}
            </span>
            <Suspend desk={desk} d={d} />
          </div>
        </Panel>
        <Panel
          title="Allowance"
          aside={<Link onClick={() => navigate('AI & Credits')}>Credits</Link>}
        >
          <Facts
            rows={[
              [
                'AI available',
                credits(b.find((v) => v.unit === 'ai_nano_usd')?.available ?? 0) + ' cr',
              ],
              [
                'Computer time',
                duration(b.find((v) => v.unit === 'computer_seconds')?.available ?? 0),
              ],
              ['AI limit', d.controls.limits.credits + ' cr'],
              ['Time limit', duration(d.controls.limits.seconds)],
              ['Open incidents', data.overview.openCases],
            ]}
          />
          <div className="action-bar">
            <Link onClick={() => navigate('Cloud Computers')}>Inspect Computers</Link>
          </div>
        </Panel>
      </div>
      <Panel title="Memberships" aside={<small>{d.members.length} current</small>}>
        <Table labels={['Account', 'Role', 'Joined', 'Access', 'Actions']}>
          {d.members.map((m) => (
            <tr key={m.id} className={m.match ? 'match' : ''}>
              <td>
                <strong>
                  {m.email} · {suffix(m.id)}
                </strong>
                <small>
                  {m.verified ? 'Verified account' : 'Unavailable'}
                  {m.match ? ' · Match' : ''}
                </small>
              </td>
              <td>{human(m.role.toLowerCase())}</td>
              <td>{date(m.joined)}</td>
              <td>
                <Pill
                  value={
                    active(m.until) || active(d.controls.until) || d.suspended
                      ? 'suspended'
                      : 'active'
                  }
                />
                {active(m.until) && <small>Until {stamp(m.until)}</small>}
              </td>
              <td>{m.verified && <Suspend desk={desk} d={d} userId={m.id} />}</td>
            </tr>
          ))}
        </Table>
      </Panel>
      <Panel
        title="Recent activity"
        aside={<Link onClick={() => navigate('Audit Logs')}>View audit</Link>}
      >
        {d.timeline.length ? (
          <div className="rows">
            {d.timeline.map((e, i) => (
              <div key={i}>
                <strong>{human(e.kind)}</strong>
                {e.userId && <span className="grow">Member {suffix(e.userId)}</span>}
                <small>{stamp(e.at)}</small>
              </div>
            ))}
          </div>
        ) : (
          <Empty>No status changes recorded.</Empty>
        )}
      </Panel>
    </>
  )
}
