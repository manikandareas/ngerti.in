import { useState } from 'react'
import { Allowance } from './Allowance'
import { userLabel } from './AllowanceEditor'
import { Directory } from './Directory'
import { Avatar } from './Lists'
import {
  Empty,
  Facts,
  Link,
  Panel,
  Pill,
  Table,
  active,
  amount,
  count,
  date,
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

function Activity({ desk, d, userId }: { desk: Desk; d: Detail; userId?: string }) {
  const [tab, setTab] = useState('Usage')
  const joined = d.members.find((m) => m.id === userId)?.joined
  const relevant = (r: { userId?: string; at: string }) =>
    (!joined || r.at >= joined) && (!userId || !r.userId || r.userId === userId)
  const holds = d.holds.filter(relevant)
  const timeline = d.timeline.filter(relevant)
  return (
    <Panel
      title="Recent activity"
      aside={<Link onClick={() => desk.navigate('Audit Logs')}>Team audit</Link>}
    >
      <div className="activity-tabs" role="group" aria-label="Activity type">
        {['Usage', 'Allowance', 'Events'].map((label) => (
          <button key={label} aria-pressed={tab === label} onClick={() => setTab(label)}>
            {label}
          </button>
        ))}
      </div>
      {tab === 'Allowance' ? (
        d.allowanceHistory.length ? (
          <div className="rows">
            {d.allowanceHistory.map((e) => (
              <div key={e.id}>
                <div className="grow">
                  <strong>
                    {e.action === 'grant'
                      ? 'Allowance started'
                      : e.action === 'activate_trial'
                        ? 'Trial activated'
                        : 'Allowance updated'}
                  </strong>
                  <small>{stamp(e.at)}</small>
                </div>
                {e.caseRef && (
                  <Link onClick={() => desk.navigate('Audit Logs', d.team.id, e.caseRef)}>
                    {e.caseRef}
                  </Link>
                )}
                <p className="basis-full">
                  {e.before && e.before !== 'unfunded' && (
                    <span className="subtle">{e.before} → </span>
                  )}
                  {e.after}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <Empty>No allowance changes for this membership.</Empty>
        )
      ) : tab === 'Usage' ? (
        holds.length ? (
          <div className="rows">
            {holds.slice(0, 10).map((h) => (
              <div key={h.id}>
                <div className="grow">
                  <strong>{h.unit === 'ai_nano_usd' ? 'Ngertiin AI' : 'Computer'}</strong>
                  <small>
                    {stamp(h.at)}
                    {h.tokens != null ? ' · ' + count(h.tokens) + ' tokens' : ''}
                  </small>
                </div>
                <strong>{amount(h.charged ?? h.amount, h.unit)}</strong>
                <Pill value={h.state} />
              </div>
            ))}
          </div>
        ) : (
          <Empty>No recent usage.</Empty>
        )
      ) : timeline.length ? (
        <div className="rows">
          {timeline.slice(0, 15).map((e, i) => (
            <div key={i}>
              <strong>{human(e.kind)}</strong>
              <span className="grow">{e.userId ? 'Member ' + suffix(e.userId) : 'Team'}</span>
              <small>{stamp(e.at)}</small>
            </div>
          ))}
        </div>
      ) : (
        <Empty>No status changes recorded.</Empty>
      )}
    </Panel>
  )
}

export function Customers({ desk }: { desk: Desk }) {
  const { data, navigate } = desk
  const d = data.detail
  if (data.directory) return <Directory desk={desk} />
  if (!d)
    return (
      <Panel title="Choose a workspace">
        <div className="rows">
          {data.teams.map((t) => (
            <div key={t.id}>
              <strong>{t.label}</strong>
              <span className="grow">
                {t.members} members · Created {date(t.created)}
              </span>
              <Link onClick={() => navigate('Users', t.id)}>Open</Link>
            </div>
          ))}
        </div>
      </Panel>
    )
  const member =
    d.members.find((m) => m.match) ??
    d.members.find((m) => m.id === d.seat) ??
    (d.members.length === 1 ? d.members[0] : undefined)
  const paused = active(member?.until) || active(d.controls.until) || d.suspended
  return (
    <>
      <header className="profile-header">
        <div className="flex items-center gap-3">
          <Avatar name={member?.email ?? d.team.label} seed={member?.id ?? d.team.id} />
          <div>
            <h1>{member ? userLabel(member) : d.team.label}</h1>
            <p>
              {member
                ? d.team.label +
                  ' · ' +
                  human(member.role.toLowerCase()) +
                  ' · Joined ' +
                  date(member.joined)
                : d.team.members + ' members'}
            </p>
          </div>
        </div>
        <Pill
          value={
            paused ? 'suspended' : d.legacy ? 'legacy' : member?.verified ? 'verified' : 'workspace'
          }
        />
      </header>
      <Allowance desk={desk} d={d} />
      <div className="split">
        <Activity desk={desk} d={d} userId={member?.id} />
        <Panel
          title="Workspace"
          aside={<Pill value={active(d.controls.until) || d.suspended ? 'suspended' : 'active'} />}
        >
          <Facts
            rows={[
              ['Team', d.team.label],
              ['Created', date(d.team.created)],
              ['Billing contact', d.contactId ? 'Member ' + suffix(d.contactId) : 'Unassigned'],
              [
                'Open incidents',
                <Link onClick={() => navigate('Incidents')}>
                  {String(data.overview.openCases)}
                </Link>,
              ],
            ]}
          />
          <div className="rows">
            <div>
              <Link onClick={() => navigate('Usage & credits')}>Usage journal</Link>
            </div>
            <div>
              <Link onClick={() => navigate('Cloud Computers')}>Cloud Computers</Link>
            </div>
            <div>
              <Link onClick={() => navigate('Billing')}>Billing history</Link>
            </div>
          </div>
        </Panel>
      </div>
      <Panel title="Members & access" aside={<small>{d.members.length} current</small>}>
        <Table labels={['Account', 'Role', 'Joined', 'Access', 'Actions']}>
          {d.members.map((m) => (
            <tr key={m.id} className={m.id === member?.id ? 'match' : ''}>
              <td>
                <button
                  className="row-link"
                  onClick={() => desk.person(m.id, d.team.id)}
                  disabled={!m.verified}
                >
                  {userLabel(m)}
                </button>
                <small>
                  {m.verified ? 'Verified account' : 'Unavailable'}
                  {m.id === d.seat ? ' · Personal seat' : ''}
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
        <div className="action-bar">
          <span>
            Entire team{active(d.controls.until) ? ' · Until ' + stamp(d.controls.until) : ''}
          </span>
          <Suspend desk={desk} d={d} />
        </div>
      </Panel>
    </>
  )
}
