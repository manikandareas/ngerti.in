import { useState } from 'react'

import { SupplierReport } from './ComputerIntervals'
import { ComputerCard } from './ComputerCard'
import { COMPUTER_FILTERS, matchesComputerFilter } from './fleet-labels'
import { Empty, Facts, Panel, count, duration, stamp, suffix } from './ui'

import type { ComputerFilter } from './fleet-labels'
import type { Desk } from './ui'

export function Computers({ desk }: { desk: Desk }) {
  const { data } = desk
  const o = data.overview
  const [filter, setFilter] = useState<ComputerFilter>('all')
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
        <SupplierReport usage={affected.supplierUsage} />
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

  const list = scoped.filter((c) => matchesComputerFilter(c, filter))
  const pendingCount = scoped.filter((c) => c.pending.length > 0).length

  return (
    <>
      <Panel
        title="Fleet health and freshness"
        aside={
          <small>
            Snapshot {stamp(data.at)} · Inventory{' '}
            {o.lastInventoryAt ? stamp(o.lastInventoryAt) : 'Not scanned'}
          </small>
        }
      >
        <div className="split facts-pair">
          <Facts
            rows={[
              ['Claimed capacity', count(o.claimed) + ' of ' + count(o.capacity)],
              ['Retained disks', count(o.retained)],
              ['State drift or issues', count(o.drifted)],
              ['Stale inventory scans', count(o.staleInventory)],
            ]}
          />
          <Facts
            rows={[
              ['Pending stops', count(o.pendingStops)],
              ['Overdue stops', count(o.overdue)],
              ['Cleanup pending', count(o.cleanupPending)],
              ['Unmatched machines', count(o.unmatched)],
            ]}
          />
        </div>
      </Panel>
      <div className="toolbar">
        <label>
          Show
          <select
            className="compact"
            value={filter}
            onChange={(e) => setFilter(e.target.value as ComputerFilter)}
          >
            {COMPUTER_FILTERS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
        <span>
          {list.length} {list.length === 1 ? 'Computer' : 'Computers'} · {pendingCount} awaiting
          confirmation · {o.overdue} overdue stops
        </span>
      </div>
      {list.length ? (
        list.map((m) => <ComputerCard key={m.id} m={m} desk={desk} />)
      ) : (
        <Panel title="Computers">
          <Empty>No matching Computers.</Empty>
        </Panel>
      )}
    </>
  )
}
