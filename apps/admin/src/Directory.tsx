import { useState } from 'react'
import { Add01Icon, ArrowRight01Icon } from '@hugeicons/core-free-icons'
import { Avatar, ListResults, ListTools, Stages } from './Lists'
import {
  Empty,
  Facts,
  Icon,
  Modal,
  Pill,
  credits,
  date,
  duration,
  stamp,
  suffix,
  teamName,
} from './ui'
import type { DirectoryRow, Unit } from './api'
import type { Desk } from './ui'

function remaining(row: DirectoryRow, unit: Unit) {
  const balance = row.balances.find((b) => b.unit === unit)
  if (!balance) return '—'
  if (balance.unlimited) return <span className="unlimited">Unlimited</span>
  const value =
    unit === 'ai_nano_usd' ? credits(balance.available) + ' cr' : duration(balance.available)
  return (
    <span>
      <strong className={balance.available ? '' : 'text-status-danger'}>{value}</strong>
      {balance.held > 0 && <small>Hold in progress</small>}
    </span>
  )
}

function AccessStatus({ row }: { row: DirectoryRow }) {
  if (!row.teamId) return <Pill value="no_workspace" />
  if (row.suspended) return <Pill value="suspended" />
  if (row.periodEnd) return <Pill value="active" />
  return (
    <Pill
      value={row.seat && row.seat !== row.id ? 'no_seat' : 'unfunded'}
      label={row.seat && row.seat !== row.id ? 'No seat' : 'No allowance'}
    />
  )
}

export function Directory({ desk }: { desk: Desk }) {
  const [selected, setSelected] = useState<DirectoryRow>()
  const { data, filter, query, person } = desk
  const list = data.directory
  if (!list) return <Empty>Refresh to load users.</Empty>
  const { rows, counts } = list
  function view(row: DirectoryRow, edit = false) {
    if (!row.teamId) setSelected(row)
    else person(row.id, row.teamId, edit)
  }
  return (
    <>
      <div className="list-controls">
        <Stages
          value={query.directory?.stage}
          change={(stage) =>
            filter({ ...query, directory: { ...query.directory, stage, page: 1 } })
          }
          stages={[
            { value: 'all', label: 'All users', count: counts.all },
            { value: 'funded', label: 'Funded', count: counts.funded },
            { value: 'unfunded', label: 'No allowance', count: counts.unfunded },
            { value: 'no_team', label: 'No workspace', count: counts.no_team },
          ]}
        />
        <ListTools desk={desk} />
      </div>
      <ListResults desk={desk} empty="No users in this view">
        <table className="people-table user-table">
          <thead>
            <tr>
              <th>User</th>
              <th>Access</th>
              <th>AI credits left</th>
              <th>Computer left</th>
              <th>Last usage</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const canEdit =
                !!row.teamId &&
                !row.restricted &&
                !row.suspended &&
                (!row.seat || row.seat === row.id)
              const full = row.balances.length > 0 && row.balances.every((b) => b.unlimited)
              return (
                <tr key={row.id + row.teamId} onClick={() => view(row)}>
                  <td>
                    <button
                      className="person-link"
                      onClick={(e) => {
                        e.stopPropagation()
                        view(row)
                      }}
                    >
                      <Avatar name={row.email} seed={row.id} />
                      <span>
                        <strong>
                          {row.email} <code>· {suffix(row.id)}</code>
                        </strong>
                        <small>
                          {row.teamId ? teamName(row.teamId) : 'Signed up ' + date(row.created)}
                        </small>
                      </span>
                    </button>
                  </td>
                  <td className="status-cell">
                    <AccessStatus row={row} />
                    {row.periodEnd && <small>Ends {date(row.periodEnd)}</small>}
                  </td>
                  <td data-label="AI credits left">{remaining(row, 'ai_nano_usd')}</td>
                  <td data-label="Computer left">{remaining(row, 'computer_seconds')}</td>
                  <td data-label="Last usage">
                    {row.lastUsed ? (
                      <span title={stamp(row.lastUsed)}>{date(row.lastUsed)}</span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="action-cell">
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      {canEdit && (
                        <button disabled={desk.loading} onClick={() => view(row, true)}>
                          {!full && <Icon i={Add01Icon} size={15} />}
                          {full ? 'Edit usage' : row.periodEnd ? 'Add usage' : 'Set up'}
                        </button>
                      )}
                      <button
                        className="icon"
                        aria-label={'View user ' + suffix(row.id)}
                        onClick={() => view(row)}
                      >
                        <Icon i={ArrowRight01Icon} size={17} />
                      </button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </ListResults>
      <small className="list-note">
        One row per workspace. Email addresses are masked for privacy. Usage covers the current
        allowance period.
      </small>
      {selected && (
        <Modal title="User details" close={() => setSelected(undefined)}>
          <div className="padded">
            <Facts
              rows={[
                ['Account', selected.email + ' · ' + suffix(selected.id)],
                ['Signed up', stamp(selected.created)],
                ['Workspace', 'Not created yet'],
              ]}
            />
            <p className="callout">
              This account needs a workspace before you can add an allowance.
            </p>
          </div>
        </Modal>
      )}
    </>
  )
}
