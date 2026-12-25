import { pendingKindLabel, settlementLabel } from './fleet-labels'
import { Facts, Pill, Table, count, duration, money, stamp } from './ui'

import type { Computer, ComputerInterval, PendingConfirmation } from './api'

export function PendingList({ items }: { items: PendingConfirmation[] }) {
  if (!items.length) return null
  return (
    <div className="rows">
      {items.map((p, i) => (
        <div key={p.kind + '-' + i}>
          <div className="grow">
            <strong>{pendingKindLabel(p.kind)}</strong>
            <small>
              Since {stamp(p.since)}
              {p.generation ? ' · Gen ' + p.generation : ''}
              {p.attempts ? ' · Attempt ' + p.attempts : ''}
            </small>
          </div>
          <Pill value={p.state} />
        </div>
      ))}
    </div>
  )
}

export function SupplierReport({ usage }: { usage: Computer['supplierUsage'] }) {
  if (!usage) return <small>Supplier usage has not been reported yet.</small>
  const total = usage.computeNanoUsd + usage.diskNanoUsd + usage.egressNanoUsd
  return (
    <section className="padded">
      <strong>Supplier usage · all generations</strong>
      <small>
        {stamp(usage.from)} – {stamp(usage.through)} · List prices before allowances
      </small>
      <Facts
        rows={[
          ['Running time', duration(usage.runningSeconds)],
          [
            'CPU and memory',
            count(usage.vcpuSeconds) + ' vCPU-s · ' + count(usage.memGiBSeconds) + ' GiB-s',
          ],
          ['Disk', count(usage.diskGiBSeconds) + ' GiB-s'],
          ['Egress', count(usage.egressBytes) + ' bytes'],
          [
            'Compute / disk / egress',
            [usage.computeNanoUsd, usage.diskNanoUsd, usage.egressNanoUsd].map(money).join(' / '),
          ],
          ['Total at list prices', money(total)],
        ]}
      />
    </section>
  )
}

export function IntervalsTable({ intervals }: { intervals: ComputerInterval[] }) {
  if (!intervals.length) return null
  return (
    <Table
      labels={[
        'Recent interval',
        'Gen',
        'Window',
        'Billable / Supplier',
        'Est. supplier cost',
        'Settlement',
      ]}
    >
      {intervals.map((iv) => (
        <tr key={iv.operation + '-' + iv.generation}>
          <td>
            <code>{iv.operation}</code>
            {iv.reservedSeconds !== undefined && (
              <small>Reserved {duration(iv.reservedSeconds)}</small>
            )}
          </td>
          <td>Gen {iv.generation}</td>
          <td>
            {stamp(iv.requested)}
            <small>
              {iv.stopped ? 'Stopped ' + stamp(iv.stopped) : 'Cutoff ' + stamp(iv.cutoff)}
            </small>
          </td>
          <td>
            {iv.customerSeconds === undefined ? 'Pending' : duration(iv.customerSeconds)} /{' '}
            {iv.supplierSeconds === undefined ? 'Pending' : duration(iv.supplierSeconds)}
            {iv.overheadSeconds ? <small>+{duration(iv.overheadSeconds)} overhead</small> : null}
          </td>
          <td>
            {money(iv.estimatedCostNanoUsd)}
            <small>
              {iv.costBasis === 'running_estimate'
                ? 'Running list est.'
                : iv.costBasis === 'settled_estimate'
                  ? 'List rate est.'
                  : 'Unreported'}
            </small>
          </td>
          <td>
            <Pill value={iv.settlement} label={settlementLabel(iv.settlement)} />
          </td>
        </tr>
      ))}
    </Table>
  )
}
