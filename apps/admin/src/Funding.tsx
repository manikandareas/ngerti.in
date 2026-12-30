import { Allowance } from './Allowance'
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
function Correction({ row, desk, d }: { row: Posting; desk: Desk; d: Detail }) {
  if (row.sponsored && row.kind !== 'debit') return <Pill value="unlimited" />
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
          before: quantity + (row.sponsored ? ' recorded under Unlimited' : ' charged'),
          after: row.sponsored
            ? 'Correct recorded usage. The saved balance stays the same.'
            : 'Return ' + quantity + ' to this period',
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
      {d ? <Allowance desk={desk} d={d} /> : <NeedTeam desk={desk} />}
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
      {d && <Journal desk={desk} d={d} />}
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
              ...(budget.computerUsage
                ? [['Included usage limit', budget.computerUsage] as const]
                : []),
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
