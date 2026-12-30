import { useState } from 'react'
import { explain, expired, request, RequestError } from './api'
import { CodeField } from './SignIn'
import { Facts, Modal, teamName } from './ui'
import type { FormEvent } from 'react'
import type { Access, ActionResult, Controls, Service } from './api'
import type { Change } from './ui'

function newReference() {
  const numbers = crypto.getRandomValues(new Uint32Array(2))
  const digits = Array.from(numbers, (n) => String(n % 1_000_000).padStart(6, '0'))
  return 'OPS-' + digits.join('')
}

const reasons = {
  customer_request: 'Customer request',
  trial: 'Trial allowance',
  meter_error: 'Metering correction',
  capacity: 'Capacity management',
  safety: 'Safety incident',
  maintenance: 'Maintenance',
  verified: 'Verification complete',
  investigation: 'Investigation',
}
type Props = {
  item: Change
  environment: string
  revision: number
  close: () => void
  done: (result?: ActionResult) => void
  signOut: () => void
}
export function Review({ item, environment, revision, close, done, signOut }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [stale, setStale] = useState(false)
  const [key] = useState(() => crypto.randomUUID())
  const [reviewedRevision] = useState(revision)
  const [uncertain, setUncertain] = useState(false)
  const { command: c } = item
  const [reference] = useState(newReference)
  const [reason, setReason] = useState(
    ['invite', 'resend_invite', 'activate_trial', 'revoke_invite'].includes(c.action)
      ? 'trial'
      : ['grant', 'adjust_allowance', 'reset_limits', 'limits'].includes(c.action)
        ? 'capacity'
        : '',
  )
  const mfa = !['stop', 'flag', 'incident'].includes(c.action)
  const verify = 'reconciled' in c || (c.action === 'incident' && c.state === 'resolved')
  async function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    if (stale) {
      done()
      return
    }
    const form = new FormData(e.currentTarget)
    setBusy(true)
    setError('')
    try {
      const result = await request<ActionResult>(
        'change',
        {
          command: c,
          revision: reviewedRevision,
          caseRef: form.get('caseRef'),
          reason,
          ...(mfa ? { code: form.get('code') } : {}),
        },
        key,
      )
      done(result)
    } catch (err) {
      if (expired(err)) {
        signOut()
        return
      }
      if (err instanceof RequestError) {
        if (['runtime_changed', 'idempotency_conflict', 'already_corrected'].includes(err.code))
          setStale(true)
        if (err.code === 'controls_unavailable') setUncertain(true)
      }
      setError(explain(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title={item.title} close={close} locked={busy}>
      <form onSubmit={apply}>
        <Facts
          rows={[
            ['Environment', environment],
            ['Target', item.target],
            ['Before', item.before],
            ['After', item.after],
          ]}
        />
        <p className="callout">{item.impact}</p>
        {!stale && (
          <>
            <div className="form-pair">
              <label>
                Case reference
                <input
                  defaultValue={item.caseRef ?? reference}
                  readOnly={!!item.caseRef || uncertain}
                  name="caseRef"
                  required
                  autoComplete="off"
                  placeholder="OPS-1001"
                  pattern="NG-[A-F0-9]{16}|OPS-[0-9]{4,12}"
                  title="Use a support reference or OPS- followed by 4 to 12 digits."
                />
              </label>
              <label>
                Reason
                <select
                  data-focus={!reason || !mfa ? true : undefined}
                  required
                  name="reason"
                  value={reason}
                  disabled={uncertain}
                  onChange={(e) => setReason(e.target.value)}
                >
                  <option value="" disabled>
                    Select a reason
                  </option>
                  {Object.entries(reasons).map(([v, s]) => (
                    <option key={v} value={v}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {verify && (
              <label className="check">
                <input type="checkbox" required />I verified the affected state and reconciled
                outstanding work.
              </label>
            )}
            {mfa && (
              <div>
                <CodeField focus={!!reason} />
                <small>Use a new code that you have not used to sign in or confirm a change.</small>
              </div>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {uncertain && <p>Retry here to check the same request without applying it twice.</p>}
        <footer>
          <button type="button" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button
            className={c.action === 'stop' || c.action === 'revoke_invite' ? 'danger' : 'primary'}
            disabled={busy}
          >
            {busy
              ? 'Checking…'
              : stale
                ? 'Refresh record'
                : uncertain
                  ? 'Retry request'
                  : c.action === 'invite'
                    ? 'Approve & invite'
                    : c.action === 'resend_invite'
                      ? 'Resend invitation'
                      : c.action === 'revoke_invite'
                        ? 'Revoke invitation'
                        : c.action === 'adjust_allowance' || c.action === 'grant'
                          ? 'Save allowance'
                          : 'Confirm change'}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

export const services: Record<Service, string> = {
  all: 'All Cloud work',
  enrollment: 'Enrollment',
  provisioning: 'New Computers',
  ai: 'Managed AI',
}
export function Services({
  access,
  teamId,
  controls,
  review,
  stopOnly = false,
}: {
  access: Access
  teamId?: string
  controls: Controls
  review: (c: Change) => void
  stopOnly?: boolean
}) {
  const target = teamId ? teamName(teamId) : 'All teams'
  return (
    <div className="rows">
      {(Object.keys(services) as Service[])
        .filter((k) => !teamId || k !== 'enrollment')
        .map((service) => {
          const stopId = controls.stops[service]
          const blocked = !access.gates.all || !access.gates[service]
          const name = services[service]
          const inherited = !!(
            (teamId && (access.global.stops[service] || access.global.stops.all)) ||
            controls.stops.all
          )
          return (
            <div key={service}>
              <div className="grow">
                <strong>{name}</strong>
                <small>
                  {target}
                  {blocked
                    ? ' · Deployment disabled'
                    : !stopId && inherited
                      ? ' · Blocked upstream'
                      : ''}
                </small>
              </div>
              <PillService stopped={!!stopId} blocked={blocked || inherited} />
              {stopId ? (
                <button
                  disabled={stopOnly || blocked}
                  onClick={() =>
                    review({
                      command: { action: 'reopen', teamId, service, stopId, reconciled: true },
                      title: 'Restore admission',
                      target: target + ' · ' + name,
                      before: 'Stopped',
                      after: 'Stop removed',
                      impact:
                        'Other restrictions remain in place. No work will resume automatically.',
                    })
                  }
                >
                  Restore
                </button>
              ) : (
                <button
                  className="stop"
                  disabled={blocked}
                  onClick={() =>
                    review({
                      command: { action: 'stop', teamId, service },
                      title: 'Stop admission',
                      target: target + ' · ' + name,
                      before: inherited ? 'Blocked upstream' : 'Enabled',
                      after: 'Stopped',
                      impact:
                        'Reject new requests for this scope. Existing reservations can settle and cleanup continues.',
                    })
                  }
                >
                  Stop
                </button>
              )}
            </div>
          )
        })}
    </div>
  )
}
function PillService({ stopped, blocked }: { stopped: boolean; blocked: boolean }) {
  return (
    <span className={'pill ' + (stopped ? 'bad' : blocked ? 'muted' : 'good')}>
      {stopped ? 'Stopped' : blocked ? 'Off' : 'Enabled'}
    </span>
  )
}
