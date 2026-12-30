import { useState } from 'react'
import {
  Analytics01Icon,
  ArrowRight01Icon,
  MailSend01Icon,
  Tick02Icon,
} from '@hugeicons/core-free-icons'
import { Avatar, ListResults, ListTools, Stages } from './Lists'
import {
  Empty,
  Icon,
  Modal,
  Panel,
  Pill,
  Table,
  date,
  duration,
  human,
  stamp,
  teamName,
} from './ui'
import type { ReactNode } from 'react'
import type { WaitlistFunnel, WaitlistRow } from './api'
import type { Desk } from './ui'

function Actions({ desk, row, expanded }: { desk: Desk; row: WaitlistRow; expanded?: boolean }) {
  const { email, status, invitationId, workspace } = row
  const { trial, inviteUntil } = desk.data.waitlist ?? {}
  const openUser = row.userId ? (
    <button onClick={() => desk.person(workspace ? row.userId! : row.email, workspace?.teamId)}>
      View user
    </button>
  ) : null
  if (workspace) {
    const { teamId } = workspace
    if (status !== 'ready' || !trial || !invitationId) return openUser

    const { gates } = desk.data
    const blocked =
      !gates.enrollment ||
      !gates.all ||
      !inviteUntil ||
      !!desk.data.global.stops.enrollment ||
      !!desk.data.global.stops.all

    return (
      <div>
        <button
          className="primary"
          disabled={blocked || desk.loading}
          onClick={() =>
            desk.review({
              title: 'Activate Personal trial',
              target: email + ' · ' + teamName(teamId),
              before: 'Verified · No allowance',
              after:
                trial.days +
                ' days · ' +
                trial.credits +
                ' AI credits · ' +
                duration(trial.seconds) +
                ' Computer',
              impact:
                'Access starts on confirmation and ends automatically. The founder pays Rp0. No Computer starts and no subscription is created.',
              command: { action: 'activate_trial', teamId, invitationId },
            })
          }
        >
          Activate trial
        </button>
        {blocked && <small>Check enrollment and pilot budget</small>}
      </div>
    )
  }
  if (row.verified || status === 'existing_account' || !trial) return openUser
  const resend = invitationId && status !== 'revoked'
  return (
    <div className="flex gap-2">
      {expanded && invitationId && status === 'invited' && (
        <button
          onClick={() =>
            desk.review({
              title: 'Revoke invitation',
              target: email,
              before: 'Invited until ' + stamp(row.expires),
              after: 'Invitation revoked',
              impact:
                'This releases the trial reservation and prevents sign-up with this invitation.',
              command: { action: 'revoke_invite', email, invitationId },
            })
          }
        >
          Revoke
        </button>
      )}
      <button
        className={resend ? '' : 'primary'}
        disabled={desk.loading || (!desk.data.waitlist?.canInvite && !row.resendUntil)}
        onClick={() =>
          desk.review({
            title: resend ? 'Resend invitation' : 'Approve and invite',
            target: email,
            before: human(status),
            after: 'Trial reserved until ' + stamp(row.resendUntil ?? inviteUntil),
            impact:
              (desk.data.environment === 'Fixture'
                ? 'Delivery is simulated. '
                : 'We’ll email this address. ') +
              `After verification, creating the first private workspace automatically starts a free ${trial.days}-day Personal trial with ${trial.credits} AI credits and ${trial.seconds / 3600} Computer hours. Approval does not start a subscription or run the Computer.`,
            command: resend
              ? { action: 'resend_invite', email, invitationId }
              : { action: 'invite', email },
          })
        }
      >
        <Icon i={resend ? MailSend01Icon : Tick02Icon} size={16} />
        {resend ? 'Resend' : expanded ? 'Approve & invite' : 'Approve'}
      </button>
    </div>
  )
}

const count = (n: number) => n.toLocaleString('en-US')
const percent = (n: number, total: number) =>
  total ? (n / total).toLocaleString('en-US', { style: 'percent', maximumFractionDigits: 1 }) : '—'

function Funnel({ data }: { data: WaitlistFunnel }) {
  const { visitors, convertedVisitors, joined, invited, verified, workspaces, trials } = data
  const stages = [
    ['Joined waitlist', joined],
    ['Invited', invited],
    ['Email verified', verified],
    ['Workspace created', workspaces],
    ['Trial activated', trials],
  ] as const

  return (
    <Panel
      title="Sign-up funnel"
      className="funnel"
      aside={
        joined > 0 && (
          <span className="text-[13px]">
            <strong>{percent(trials, joined)}</strong> activated a trial
          </span>
        )
      }
    >
      <div className="padded">
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[13px]">
          <span>
            <strong>{count(visitors)}</strong> unique website{' '}
            {visitors === 1 ? 'visitor' : 'visitors'}
          </span>
          {visitors > 0 && (
            <>
              <span>
                <strong>{count(convertedVisitors)}</strong> joined (
                {percent(convertedVisitors, visitors)})
              </span>
              <span className="subtle">{count(visitors - convertedVisitors)} didn’t join</span>
            </>
          )}
        </div>
        <small className="mt-1">
          Visitors are estimated by browser. The stages below follow everyone who joined in the
          selected period, including untracked signups.
        </small>
      </div>
      {joined > 0 ? (
        <Table labels={['Stage', 'Applicants', 'From previous', 'Drop-off']}>
          {stages.map(([label, value], i) => {
            const previous = stages[i - 1]?.[1] ?? 0
            return (
              <tr key={label}>
                <td>
                  <div className="flex items-center gap-4">
                    <span className="min-w-32">{label}</span>
                    <span className="funnel-track" aria-hidden="true">
                      <span style={{ width: (value / joined) * 100 + '%' }} />
                    </span>
                  </div>
                </td>
                <td>
                  <strong>{count(value)}</strong>
                </td>
                <td>{percent(value, previous)}</td>
                <td>{i ? count(previous - value) : '—'}</td>
              </tr>
            )
          })}
        </Table>
      ) : (
        <Empty>No new waitlist signups in this period.</Empty>
      )}
    </Panel>
  )
}

export function ConversionReport({ desk, children }: { desk: Desk; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)}>
        <Icon i={Analytics01Icon} size={16} /> Conversion report
      </button>
      {open && desk.data.waitlist && (
        <Modal className="report" title="Conversion report" close={() => setOpen(false)}>
          <div className="padded space-y-3">
            {children}
            <Funnel data={desk.data.waitlist.funnel} />
          </div>
        </Modal>
      )}
    </>
  )
}

const labels = {
  waiting: 'Pending',
  invited: 'Invited',
  verified: 'Verified',
  ready: 'Ready for trial',
  active: 'Active',
  review: 'Needs review',
  suspended: 'Suspended',
  existing_account: 'Existing account',
  revoked: 'Revoked',
  expired: 'Invite expired',
}
const deliveries: Record<string, string> = {
  simulated: 'Simulated delivery',
  invalid_address: 'Invalid address',
  provider_accepted: 'Accepted by email provider',
  unknown: 'Delivery unconfirmed',
  queued: 'Email queued',
  sending: 'Sending email',
}
function Status({ row }: { row: WaitlistRow }) {
  const { status, period, delivery } = row
  const issue = delivery === 'invalid_address' || delivery === 'unknown'
  const label = status === 'expired' && period ? 'Trial ended' : labels[status]
  return (
    <div>
      <Pill
        value={status}
        label={label}
        tone={
          status === 'waiting' || status === 'review'
            ? 'warn'
            : status === 'invited' && issue
              ? 'bad'
              : status === 'invited'
                ? 'muted'
                : undefined
        }
      />
      {status === 'invited' && (
        <small>{issue ? deliveries[delivery] : 'Expires ' + date(row.expires)}</small>
      )}
      {status === 'verified' && <small>Awaiting workspace</small>}
      {period && (
        <small>
          {status === 'expired' ? 'Ended ' : 'Ends '}
          {date(period.end)}
        </small>
      )}
    </div>
  )
}

function Application({ row, desk, close }: { row: WaitlistRow; desk: Desk; close: () => void }) {
  const { trial } = desk.data.waitlist!
  const { period, workspace, delivery } = row
  const events = [
    ['Joined waitlist', stamp(row.joined), true],
    [
      'Invitation approved',
      row.invited ? stamp(row.invited) : '',
      row.invited || row.invitationId || row.revoked,
    ],
    ...(row.revoked
      ? [['Invitation revoked', stamp(row.revoked), true]]
      : row.status === 'expired' && !period
        ? [['Invitation expired', stamp(row.expires), true]]
        : [
            ['Email verified', row.verified ? stamp(row.verified) : '', row.verified],
            ['Workspace created', workspace ? teamName(workspace.teamId) : '', workspace],
            [
              'Trial activated',
              period ? stamp(period.start) + ' – ' + stamp(period.end) : '',
              period,
            ],
          ]),
  ] as const
  return (
    <Modal title="Application details" close={close} className="drawer">
      <div className="drawer-content">
        <div className="flex items-center gap-3">
          <Avatar name={row.email} />
          <div className="min-w-0">
            <h2 className="break-anywhere mb-1">{row.email}</h2>
            <Status row={row} />
          </div>
        </div>
        <section>
          <h3>Intended use</h3>
          <p className="break-anywhere whitespace-pre-wrap">
            {row.useCase || 'No use case provided.'}
          </p>
        </section>
        {row.status === 'existing_account' ? (
          <p className="callout">
            An account already exists for this address. No invitation is needed.
          </p>
        ) : (
          <section>
            <h3>Progress</h3>
            <ol className="milestones">
              {events.map(([label, text, done], index) => (
                <li key={String(label)} className={done ? 'done' : ''}>
                  <span>{done ? <Icon i={Tick02Icon} size={14} /> : index + 1}</span>
                  <div>
                    {String(label)}
                    {text && <small>{String(text)}</small>}
                    {index === 1 && delivery && <small>{deliveries[delivery]}</small>}
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}
        {row.status === 'review' && (
          <p className="callout">Verify the account and team before changing access.</p>
        )}
        {!row.verified && row.status !== 'existing_account' && (
          <section>
            <h3>Personal trial</h3>
            <p>
              {trial.days} days · {trial.credits} AI credits · {trial.seconds / 3600} Computer hours
            </p>
            <small>Starts when the verified user creates their first private workspace.</small>
          </section>
        )}
      </div>
      <footer>
        <Actions row={row} desk={desk} expanded />
      </footer>
    </Modal>
  )
}

export function Waitlist({ desk }: { desk: Desk }) {
  const [application, setApplication] = useState<string>()
  const list = desk.data.waitlist
  if (!list) return <Empty>Refresh to load the waitlist.</Empty>
  const { rows, counts, canInvite } = list
  const selected = rows.find((row) => row.email === application)
  const { query, filter } = desk
  return (
    <>
      <div className="list-controls">
        <Stages
          value={query.waitlist?.stage}
          change={(stage) => filter({ ...query, waitlist: { ...query.waitlist, stage, page: 1 } })}
          stages={[
            { value: 'all', label: 'All applicants', count: counts.all },
            { value: 'pending', label: 'Pending', count: counts.pending },
            { value: 'invited', label: 'Invited', count: counts.invited },
            { value: 'joined', label: 'Joined', count: counts.joined },
            { value: 'closed', label: 'Expired or revoked', count: counts.closed },
          ]}
        />
        <ListTools desk={desk} />
      </div>
      {!canInvite && (
        <div className="callout flex flex-wrap items-center justify-between gap-2">
          {list.inviteUntil
            ? 'Invitations are paused. Check enrollment, email, AI and Computer access.'
            : 'Invitations are paused. Check the budget and dates for a full trial.'}
          <button onClick={() => desk.navigate(list.inviteUntil ? 'Settings' : 'Billing')}>
            {list.inviteUntil ? 'Check settings' : 'Review budget'}
          </button>
        </div>
      )}
      <ListResults
        desk={desk}
        empty={
          query.waitlist?.stage === 'pending'
            ? 'All applications reviewed'
            : 'No applications here yet'
        }
      >
        <table className="people-table wait-table">
          <thead>
            <tr>
              <th>Applicant</th>
              <th>Intended use</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.email} onClick={() => setApplication(row.email)}>
                <td>
                  <button className="person-link" onClick={() => setApplication(row.email)}>
                    <Avatar name={row.email} />
                    <span>
                      <strong>{row.email}</strong>
                      <small>Applied {date(row.joined)}</small>
                    </span>
                  </button>
                </td>
                <td className="use-case">
                  <div className="line-clamp-2 break-anywhere">{row.useCase || '—'}</div>
                </td>
                <td className="status-cell">
                  <Status row={row} />
                </td>
                <td className="action-cell">
                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <Actions desk={desk} row={row} />
                    <button
                      className="icon"
                      aria-label={'Details for ' + row.email}
                      onClick={() => setApplication(row.email)}
                    >
                      <Icon i={ArrowRight01Icon} size={17} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </ListResults>
      {selected && (
        <Application row={selected} desk={desk} close={() => setApplication(undefined)} />
      )}
    </>
  )
}
