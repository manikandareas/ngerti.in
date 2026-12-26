import { useState } from 'react'
import {
  Empty,
  Facts,
  Link,
  NeedTeam,
  Panel,
  Pill,
  Table,
  active,
  amount,
  count,
  credits,
  date,
  duration,
  human,
  money,
  stamp,
  suffix,
} from './ui'
import type { Desk } from './ui'
import type { Detail, Posting } from './api'
import type { FormEvent } from 'react'

function Allowance({ desk, d }: { desk: Desk; d: Detail }) {
  const [mode, setMode] = useState<'grant' | 'limits'>()
  const { caps, gates, global, budget } = desk.data
  const maxDays =
    budget.status === 'unconfigured'
      ? 31
      : Math.min(31, Math.floor((Date.parse(budget.end) - Date.now()) / 86400_000))
  const p = d.periods.find((f) => Date.parse(f.start) <= Date.now() && active(f.end))
  const balance = d.balances.filter((b) => b.periodId === p?.periodId)
  const limit = d.controls.limits
  const contact = d.contactId ?? d.members.find((m) => m.verified && m.role === 'ADMINISTRATOR')?.id
  const members = d.members.filter((m) => m.verified && (!d.seat || m.id === d.seat))
  const restriction = d.own
    ? 'Changes to your own allowance need independent review.'
    : d.legacy
      ? 'Check legacy billing ownership before making changes.'
      : undefined
  const grantBlock =
    ['stopped', 'outside_window'].includes(budget.status) || maxDays < 1
      ? 'The pilot budget blocks new grants.'
      : !desk.data.gates.enrollment ||
          !gates.all ||
          global.stops.enrollment ||
          global.stops.all ||
          d.controls.stops.all
        ? 'Enrollment is stopped.'
        : d.suspended || active(d.controls.until)
          ? 'This team is suspended.'
          : !contact || !members.length
            ? 'A verified billing administrator and member are required.'
            : undefined
  const capsLabel = (ai: number, seconds: number) => ai + ' credits · ' + duration(seconds)
  function preview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    const credits = Number(f.get('credits'))
    const seconds = Number(f.get('seconds'))
    const userId = String(f.get('userId'))
    const days = Number(f.get('days'))
    const teamId = d.team.id
    const target = d.team.label
    if (mode === 'grant' && contact) {
      desk.review({
        title: 'Issue Personal grant',
        target: target + ' · Member ' + suffix(userId) + ' · Contact ' + suffix(contact),
        before: 'No current allowance',
        after: capsLabel(credits, seconds) + ' for ' + days + ' days',
        impact:
          'Start one manual period now. No cash is collected. This does not start a Computer.',
        command: {
          action: 'grant',
          userId,
          teamId,
          contactId: contact,
          accountRevision: d.accountRevision,
          credits,
          seconds,
          days,
        },
      })
    } else if (mode === 'limits') {
      desk.review({
        title: 'Change usage limits',
        target,
        before: capsLabel(limit.credits, limit.seconds),
        after: capsLabel(credits, seconds),
        impact:
          limit.credits > credits || limit.seconds > seconds
            ? 'Reducing a limit requests a stop for active work. Existing holds can settle.'
            : 'The funded balance still caps available use. This adds no credits.',
        command: { action: 'limits', teamId, credits, seconds },
      })
    }
  }
  return (
    <Panel
      title="Personal allowance"
      aside={<span className="subtle">{p ? 'Expires ' + date(p.end) : 'No active period'}</span>}
    >
      {balance.length ? (
        <Table labels={['Meter', 'Included', 'Used', 'Held', 'Available', 'Limit']}>
          {balance.map((b) => (
            <tr key={b.id}>
              <td>{b.unit === 'ai_nano_usd' ? 'Managed AI' : 'Computer'}</td>
              {[b.included, b.used, b.held].map((v, i) => (
                <td key={i}>{amount(v, b.unit)}</td>
              ))}
              <td>
                <strong>{amount(b.available, b.unit)}</strong>
              </td>
              <td>{b.unit === 'ai_nano_usd' ? limit.credits + ' cr' : duration(limit.seconds)}</td>
            </tr>
          ))}
        </Table>
      ) : (
        <Empty>No current grant. A manual grant can fund one member.</Empty>
      )}
      {restriction ? (
        <p className="padded">{restriction}</p>
      ) : (
        <>
          <div className="action-bar">
            <span>
              {!p && grantBlock
                ? grantBlock
                : 'Per period · Up to ' + capsLabel(caps.credits, caps.seconds)}
            </span>
            <div className="flex flex-wrap gap-2">
              {d.accountRevision > 0 && (
                <button onClick={() => setMode(mode === 'limits' ? undefined : 'limits')}>
                  Edit limits
                </button>
              )}
              {!p && (
                <button
                  disabled={!!grantBlock}
                  onClick={() => setMode(mode === 'grant' ? undefined : 'grant')}
                >
                  Issue grant
                </button>
              )}
            </div>
          </div>
          {mode && (mode !== 'grant' || !grantBlock) && (
            <form key={mode} className="inline-form" onSubmit={preview}>
              {mode === 'grant' && (
                <div className="form-pair">
                  <label>
                    Member
                    <select
                      name="userId"
                      required
                      defaultValue={members.length === 1 ? members[0]?.id : ''}
                    >
                      <option value="" disabled>
                        Select member
                      </option>
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.email} · {suffix(m.id)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Days
                    <input
                      name="days"
                      type="number"
                      required
                      min={1}
                      max={maxDays}
                      defaultValue={Math.min(30, maxDays)}
                    />
                  </label>
                </div>
              )}
              <div className="form-pair">
                <label>
                  AI credits
                  <input
                    type="number"
                    required
                    min={0}
                    max={caps.credits}
                    name="credits"
                    defaultValue={mode === 'limits' ? limit.credits : 10}
                  />
                </label>
                <label>
                  Computer seconds
                  <input
                    type="number"
                    required
                    min={0}
                    max={caps.seconds}
                    name="seconds"
                    defaultValue={mode === 'limits' ? limit.seconds : 3600}
                  />
                </label>
              </div>
              <footer>
                <button type="button" onClick={() => setMode(undefined)}>
                  Cancel
                </button>
                <button className="primary">Review {mode}</button>
              </footer>
            </form>
          )}
        </>
      )}
    </Panel>
  )
}
function Correction({ row, desk, d }: { row: Posting; desk: Desk; d: Detail }) {
  if (row.kind !== 'debit') return row.source ? 'Linked to ' + suffix(row.source) : '—'
  const bucket = d.balances.find((b) => b.id === row.bucketId)
  if (row.corrected) return <Pill value="corrected" />
  if (d.own) return 'Own balance · Disabled'
  if (!bucket || !active(bucket.end)) return 'Period ended'
  if (row.amount > desk.data.caps.reverse[row.unit]) return 'Above solo limit'
  const quantity = amount(row.amount, row.unit)
  return (
    <button
      onClick={() =>
        desk.review({
          title: 'Reverse linked debit',
          target: d.team.label + ' · Debit ' + suffix(row.id) + ' · Member ' + suffix(row.userId),
          before: quantity + ' charged',
          after: 'Return ' + quantity + ' to this period',
          impact:
            'A single linked correction will be recorded. Supplier costs and cash remain unchanged.',
          command: {
            action: 'reverse',
            teamId: d.team.id,
            debitId: row.id,
            bucketRevision: bucket.revision,
            amount: row.amount,
          },
        })
      }
    >
      Reverse
    </button>
  )
}
function Journal({ desk, d, billing = false }: { desk: Desk; d: Detail; billing?: boolean }) {
  const [selected, setSelected] = useState<string>()
  const operation = selected ?? desk.data.cases.find((c) => c.ref === desk.caseRef)?.operation
  const filter = (x: { operation: string }) =>
    !operation || operation === 'all' || operation === x.operation
  const rows = d.postings.filter(filter)
  const holds = d.holds.filter(filter)
  const focused = !!operation && operation !== 'all'
  return (
    <>
      <Panel
        title="Usage journal"
        aside={
          focused ? (
            <button onClick={() => setSelected('all')}>Show all entries</button>
          ) : (
            <small>Latest 100 · Select an operation to trace it</small>
          )
        }
      >
        {rows.length ? (
          <Table labels={['Entry', 'Time', 'Type', 'Amount', 'Operation', 'Action']}>
            {rows.map((j) => (
              <tr key={j.id}>
                <td>
                  <code>{suffix(j.id)}</code>
                </td>
                <td>{stamp(j.at)}</td>
                <td>{human(j.kind)}</td>
                <td>{amount(j.amount, j.unit)}</td>
                <td>
                  <button className="row-link" onClick={() => setSelected(j.operation)}>
                    <code>{j.operation}</code>
                  </button>
                </td>
                <td>
                  {billing ? (
                    <button
                      onClick={() =>
                        desk.review({
                          title: 'Flag billing exception',
                          target: d.team.label + ' · Entry ' + suffix(j.id),
                          before: human(j.kind) + ' · ' + amount(j.amount, j.unit),
                          after: 'Open for investigation',
                          impact:
                            'Flag the posting without changing the balance or retrying a payment.',
                          command: { action: 'flag', teamId: d.team.id, entryId: j.id },
                        })
                      }
                    >
                      Flag
                    </button>
                  ) : (
                    <Correction row={j} desk={desk} d={d} />
                  )}
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>No matching entries recorded.</Empty>
        )}
      </Panel>
      <Panel
        title="Reservations"
        aside={<small>{focused ? 'Linked operation' : 'Latest 100'}</small>}
      >
        {holds.length ? (
          <Table
            labels={['Operation', 'Reserved', 'Charged', 'State', 'Deadline', 'Supplier cost']}
          >
            {holds.map((h) => (
              <tr key={h.id}>
                <td>
                  <code>{h.operation}</code>
                  <small>
                    Gen {h.generation} · {stamp(h.at)}
                  </small>
                </td>
                <td>{amount(h.amount, h.unit)}</td>
                <td>{h.charged === undefined ? '—' : amount(h.charged, h.unit)}</td>
                <td>
                  <Pill value={h.state} />
                </td>
                <td>{stamp(h.deadline)}</td>
                <td>{money(h.supplierNanoUsd)}</td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>No matching reservations.</Empty>
        )}
      </Panel>
    </>
  )
}
export function Credits({ desk }: { desk: Desk }) {
  const { data, navigate } = desk
  const d = data.detail
  const credential = data.credential
  const on =
    data.gates.all &&
    data.gates.ai &&
    !data.global.stops.ai &&
    !data.global.stops.all &&
    !d?.controls.stops.ai &&
    !d?.controls.stops.all
  return (
    <>
      <Panel
        title="Managed AI"
        aside={<Link onClick={() => navigate('Settings')}>Service controls</Link>}
      >
        <div className="rows">
          <div>
            <strong>Flash v1</strong>
            <span className="grow">
              {data.overview.tokens === null
                ? 'Tokens unreported'
                : count(data.overview.tokens) + ' tokens'}{' '}
              · {credits(data.overview.used)} cr
            </span>
            <Pill value={on ? 'enabled' : 'stopped'} />
          </div>
          <div>
            <div className="grow">
              <strong>Platform credential</strong>
              <small>
                {credential.state === 'unconfigured'
                  ? 'No live key connected. Health, expiry and last use unavailable.'
                  : credential.state === 'confirmed'
                    ? 'Rotation confirmed ' +
                      stamp(credential.confirmedAt) +
                      ' · Expires ' +
                      stamp(credential.expires) +
                      ' · Last used ' +
                      stamp(credential.lastUsed)
                    : credential.state === 'failed'
                      ? 'Rotation failed. Review the incident.'
                      : 'Rotation queued for the secret manager.'}
              </small>
            </div>
            {credential.ref ? (
              <Link onClick={() => navigate('Incidents', undefined, credential.ref)}>
                View request
              </Link>
            ) : (
              <button
                onClick={() =>
                  desk.review({
                    title: 'Request key rotation',
                    target: 'All teams · Flash v1',
                    before: 'No open rotation request',
                    after: 'Pending handoff',
                    impact:
                      'Queue a request for the secret manager. This action does not change the key. The manager must confirm rotation.',
                    command: { action: 'rotation', model: 'flash-v1' },
                  })
                }
              >
                Request rotation
              </button>
            )}
          </div>
        </div>
      </Panel>
      {d ? (
        <>
          <Allowance desk={desk} d={d} />
          <Journal desk={desk} d={d} />
        </>
      ) : (
        <NeedTeam desk={desk} />
      )}
    </>
  )
}

export function Billing({ desk }: { desk: Desk }) {
  const { data } = desk
  const d = data.detail
  const o = data.overview
  const budget = data.budget
  return (
    <>
      <div className="split">
        <Panel title="Service usage" aside={<small>Personal v1</small>}>
          <Facts
            rows={[
              [
                'Payer',
                d?.contactId ? 'Member ' + suffix(d.contactId) : d ? 'Unassigned' : 'All teams',
              ],
              ['AI credits used', credits(o.used)],
              ['Manual grant time', duration(o.trialSeconds)],
              ['Paid hours', 'Checkout disabled'],
              ['Retained disks', o.retained],
              ['Unsettled holds', o.unsettled],
            ]}
          />
        </Panel>
        <Panel title="Supplier reconciliation" aside={<small>{data.environment} workspace</small>}>
          <Facts
            rows={[
              ['Reported AI cost', money(o.supplierNanoUsd)],
              ['Latest report', stamp(o.lastReport)],
              ['Supplier time', duration(o.supplierSeconds)],
              ['Time difference', duration(o.supplierSeconds - o.trialSeconds)],
              ['Transfer and minimums', 'Unreported'],
              ['FX and fees', 'Unreported'],
            ]}
          />
        </Panel>
      </div>
      <Panel
        title="Estimated pilot cost"
        aside={
          <Pill value={budget.status} tone={budget.status === 'warning' ? 'warn' : undefined} />
        }
      >
        <div className="padded">
          <p>Personal v1 · All teams · {data.environment} workspace</p>
          <small>
            Budget window from {date(budget.start)} to {date(budget.end)}. Includes full grants and
            configured reserves.
          </small>
        </div>
        <Table labels={['Supplier', 'Committed', 'Reserve included', 'Ceiling', 'Remaining']}>
          {(
            [
              ['Managed AI', budget.ai],
              ['Computer · Pro', budget.computer],
              ...(budget.computerUsage ? [['Included usage limit', budget.computerUsage] as const] : []),
            ] as const
          ).map(([label, b]) => (
            <tr key={label}>
              <td>{label}</td>
              <td>{money(b.committed)}</td>
              <td>{money(b.reserved)}</td>
              <td>{money(b.ceiling)}</td>
              <td>{money(b.remaining)}</td>
            </tr>
          ))}
        </Table>
        <div className="rows">
          <div>
            <span>Estimated Computer usage at list rates</span>
            <strong>{money(budget.listCost)}</strong>
          </div>
          <div>
            <span>Shared minimum · Unused portion</span>
            <strong>
              {money(budget.minimum)} · {money(budget.unusedMinimum)}
            </strong>
          </div>
        </div>
        <div className="padded">
          <small>
            Planning estimate at $0.017 per hour and Rp19,000 per USD. Supplier invoices, transfer,
            exchange rates and payment fees remain unverified. A configured budget warns at 80% and
            stops new grants and provisioning at 95%.
          </small>
        </div>
      </Panel>
      {d ? (
        <>
          <Panel title="Allowance periods">
            {d.periods.length ? (
              <Table labels={['Start', 'End', 'Beneficiary', 'Status']}>
                {d.periods.map((p) => (
                  <tr key={p.periodId}>
                    <td>{stamp(p.start)}</td>
                    <td>{stamp(p.end)}</td>
                    <td>Member {suffix(p.userId)}</td>
                    <td>
                      <Pill value={p.frozen ? 'frozen' : active(p.end) ? 'active' : 'expired'} />
                    </td>
                  </tr>
                ))}
              </Table>
            ) : (
              <Empty>No allowance periods.</Empty>
            )}
          </Panel>
          <Journal desk={desk} d={d} billing />
        </>
      ) : (
        <NeedTeam desk={desk} />
      )}
    </>
  )
}
