import { Empty, Panel, Pill, Table, date, duration, human, stamp, teamName } from './ui'
import type { WaitlistFunnel, WaitlistRow } from './api'
import type { Desk } from './ui'

function Actions({ desk, row }: { desk: Desk; row: WaitlistRow }) {
  const { email, status, invitationId, workspace } = row
  const trial = desk.data.waitlist?.trial
  if (workspace) {
    const { teamId } = workspace
    if (status !== 'ready' || !trial || !invitationId)
      return <button onClick={() => desk.navigate('AI & Credits', teamId)}>View usage</button>

    const { budget, gates, at } = desk.data
    const blocked =
      !gates.enrollment ||
      !gates.all ||
      budget.status === 'stopped' ||
      budget.status === 'outside_window' ||
      (budget.status !== 'unconfigured' &&
        Date.parse(at) + trial.days * 86400_000 > Date.parse(budget.end))

    return (
      <div>
        <button
          className="primary"
          disabled={blocked}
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
  if (row.verified || status === 'existing_account') return null
  const resend = invitationId && status !== 'revoked'
  return (
    <div className="flex gap-2">
      {invitationId && status === 'invited' && (
        <button
          onClick={() =>
            desk.review({
              title: 'Revoke invitation',
              target: email,
              before: 'Invited until ' + stamp(row.expires),
              after: 'Invitation revoked',
              impact: 'This invitation will no longer allow the recipient to create an account.',
              command: { action: 'revoke_invite', email, invitationId },
            })
          }
        >
          Revoke
        </button>
      )}
      <button
        className={resend ? '' : 'primary'}
        disabled={!desk.data.waitlist?.canInvite}
        onClick={() =>
          desk.review({
            title: resend ? 'Resend invitation' : 'Approve and invite',
            target: email,
            before: human(status),
            after: 'Invited for 7 days',
            impact:
              desk.data.environment === 'Fixture'
                ? 'This drill simulates delivery. No email will be sent.'
                : 'An email will be sent to this address. The recipient must verify it to sign up. No credits or charges are applied.',
            command: resend
              ? { action: 'resend_invite', email, invitationId }
              : { action: 'invite', email },
          })
        }
      >
        {resend ? 'Resend' : 'Approve & invite'}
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
    ['Invitation sent', invited],
    ['Email verified', verified],
    ['Workspace created', workspaces],
    ['Trial activated', trials],
  ] as const

  return (
    <Panel
      title="Founder funnel"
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
        <Table labels={['Stage', 'Founders', 'From previous', 'Drop-off']}>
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

export function Waitlist({ desk }: { desk: Desk }) {
  const list = desk.data.waitlist
  if (!list) return <Empty>Refresh to load the waitlist.</Empty>
  const { rows, next, canInvite } = list
  const show = (after?: string) => desk.filter({ days: desk.query.days, waitlist: { after } })
  return (
    <>
      <Funnel data={list.funnel} />
      <Panel
        title="All founder applications"
        aside={
          <div className="flex gap-2">
            {desk.query.waitlist?.after && <button onClick={() => show()}>First page</button>}
            {next && <button onClick={() => show(next)}>Next page</button>}
          </div>
        }
      >
        {!canInvite && (
          <p className="callout">Invitations are paused. Check enrollment and email settings.</p>
        )}
        {rows.length ? (
          <Table labels={['Applicant', 'Use case', 'Access', 'Actions']}>
            {rows.map((row) => (
              <tr key={row.email}>
                <td className="max-w-xs whitespace-normal [overflow-wrap:anywhere]">
                  <strong>{row.email}</strong>
                  <small>Joined {date(row.joined)}</small>
                </td>
                <td className="min-w-48 max-w-sm whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {row.useCase || '—'}
                </td>
                <td>
                  <Pill
                    value={row.status}
                    label={
                      row.status === 'expired'
                        ? row.period
                          ? 'Trial ended'
                          : 'Invite expired'
                        : undefined
                    }
                    tone={row.status === 'invited' || row.status === 'review' ? 'warn' : undefined}
                  />
                  {row.workspace && <small>{teamName(row.workspace.teamId)}</small>}
                  {row.verified && !row.period && <small>Verified {stamp(row.verified)}</small>}
                  {row.status === 'verified' && <small>Awaiting workspace creation</small>}
                  {row.period && (
                    <>
                      <small>Start · {new Date(row.period.start).toLocaleString('en-GB')}</small>
                      <small>End · {new Date(row.period.end).toLocaleString('en-GB')}</small>
                    </>
                  )}
                  {row.status === 'invited' && <small>Expires {stamp(row.expires)}</small>}
                  {row.delivery && row.status === 'invited' && <small>{human(row.delivery)}</small>}
                </td>
                <td>
                  <Actions desk={desk} row={row} />
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>No applications on this page.</Empty>
        )}
      </Panel>
    </>
  )
}
