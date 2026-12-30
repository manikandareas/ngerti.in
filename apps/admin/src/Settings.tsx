import { useState } from 'react'
import { Services } from './Review'
import { Empty, Facts, Panel, Pill, Table, human, stamp, suffix, teamName } from './ui'
import type { Desk } from './ui'
import type { FormEvent } from 'react'

const actions = [
  'login',
  'emergency_login',
  'logout',
  'provision_owner',
  'recovery_started',
  'recovery_completed',
  'lookup',
  'dashboard',
  'waitlist',
  'directory',
  'invite',
  'activate_trial',
  'resend_invite',
  'revoke_invite',
  'grant',
  'adjust_allowance',
  'reset_limits',
  'reverse',
  'limits',
  'flag',
  'rotation',
  'suspend',
  'restore',
  'pause',
  'quarantine',
  'release',
  'drain',
  'stop',
  'reopen',
  'incident',
  'revoke',
  'manual_grant',
  'begin_run',
  'reserve_ai_nano_usd',
  'reserve_computer_seconds',
  'dispatch_provision',
  'dispatch_resume',
  'dispatch_model',
  'stop_lookup',
  'change',
  'request',
  'recover',
  'confirm',
  'session',
]
export function Audit({ desk }: { desk: Desk }) {
  const { data, filter, query } = desk
  const [ref, setRef] = useState(query.auditCase ?? desk.caseRef ?? '')
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    filter({
      ...query,
      auditAction: String(form.get('action')) || undefined,
      auditCase: ref || undefined,
      before: undefined,
    })
  }
  return (
    <Panel title="Audit history" aside={<small>Read only · Latest 50 per page</small>}>
      <form className="toolbar padded" onSubmit={submit}>
        <label>
          Action
          <select name="action" defaultValue={query.auditAction ?? ''} className="compact">
            <option value="">All actions</option>
            {actions.map((v) => (
              <option key={v} value={v}>
                {human(v)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Case
          <input
            className="compact"
            value={ref}
            onChange={(e) => setRef(e.target.value.toUpperCase())}
            pattern="NG-[A-F0-9]{16}|OPS-[0-9]{4,12}"
            placeholder="Any reference"
          />
        </label>
        <button>Filter</button>
        <button
          type="reset"
          onClick={() => {
            setRef('')
            filter({ teamId: query.teamId, days: query.days })
          }}
        >
          Clear
        </button>
      </form>
      {data.audit.length ? (
        <Table
          labels={[
            'Time',
            'Action',
            'Team or target',
            'Case and reason',
            'Change or result',
            'Status',
          ]}
        >
          {data.audit.map((r) => (
            <tr key={r.id}>
              <td>
                {stamp(r.at)}
                <small>{human(r.actor)}</small>
              </td>
              <td>
                <strong>{human(r.action)}</strong>
                {r.independent && <small>Independent log</small>}
              </td>
              <td>
                {r.teamId ? teamName(r.teamId) : 'Platform'}
                {r.subject && (
                  <small>
                    {r.subject.length >= 20 && !r.subject.startsWith('NG-')
                      ? '…' + r.subject.slice(-10)
                      : r.subject}
                  </small>
                )}
              </td>
              <td>
                <code>{r.caseRef ?? '—'}</code>
                {r.reason && <small>{human(r.reason)}</small>}
              </td>
              <td>
                {r.before || r.after ? (
                  <>
                    {r.before}
                    <small>→ {r.after}</small>
                  </>
                ) : r.code ? (
                  human(r.code)
                ) : (
                  '—'
                )}
              </td>
              <td>
                <Pill value={r.outcome} />
              </td>
            </tr>
          ))}
        </Table>
      ) : (
        <Empty>No events match these filters.</Empty>
      )}
      {(data.moreAudit || query.before) && (
        <div className="action-bar">
          <button disabled={!query.before} onClick={() => filter({ ...query, before: undefined })}>
            Latest events
          </button>
          <button
            disabled={!data.moreAudit}
            onClick={() => {
              const last = data.audit.at(-1)
              if (last) filter({ ...query, before: { at: last.at, id: last.id } })
            }}
          >
            Older events
          </button>
        </div>
      )}
    </Panel>
  )
}

export function Settings({ desk, recover }: { desk: Desk; recover: () => void }) {
  const { data, review } = desk
  const d = data.detail
  return (
    <>
      {d && (
        <Panel title={d.team.label + ' · Service controls'}>
          <Services access={data} teamId={d.team.id} controls={d.controls} review={review} />
        </Panel>
      )}
      <Panel title="Platform controls" aside={<small>Applies across all teams</small>}>
        <Services access={data} controls={data.global} review={review} />
      </Panel>
      <div className="split">
        <Panel title="Owner security" aside={<Pill value="verified" />}>
          <Facts
            rows={[
              ['Account', 'Cloud Owner · ' + data.owner],
              ['MFA', 'Authenticator app'],
              ['Offline codes', data.codes + ' remaining'],
              ['Session expires', stamp(data.expires)],
            ]}
          />
          <div className="action-bar">
            <span>Recovery signs you out first.</span>
            <button onClick={recover}>Recover access</button>
          </div>
        </Panel>
        <Panel title="Plan version">
          <Facts
            rows={[
              ['Plan', 'Personal v1'],
              ['Tariff', 'Flash v1'],
              ['AI per top-up', data.caps.credits + ' credits'],
              ['Computer per top-up', data.caps.seconds / 3600 + ' hours'],
              ['Unlimited', 'Per resource, until the period ends'],
              ['Checkout', 'Disabled'],
            ]}
          />
        </Panel>
      </div>
      <Panel title="Owner sessions" aside={<small>30 minutes idle · 8 hours maximum</small>}>
        <Table labels={['Session', 'Signed in', 'Last seen', 'Expires', '']}>
          {data.sessions.map((s) => (
            <tr key={s.ref}>
              <td>
                <code>{suffix(s.ref)}</code>
              </td>
              <td>{stamp(s.issued)}</td>
              <td>{stamp(s.seen)}</td>
              <td>{stamp(s.expires)}</td>
              <td>
                {s.current ? (
                  <Pill value="current" />
                ) : (
                  <button
                    onClick={() =>
                      review({
                        title: 'Revoke owner session',
                        target: 'Owner session ' + suffix(s.ref),
                        before: 'Active',
                        after: 'Revoked',
                        impact: 'This session must sign in again on its next request.',
                        command: { action: 'revoke', ref: s.ref },
                      })
                    }
                  >
                    Revoke
                  </button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </Panel>
    </>
  )
}
