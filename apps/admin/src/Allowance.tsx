import { useState } from 'react'
import { Add01Icon, Coins01Icon, ComputerIcon, Settings02Icon } from '@hugeicons/core-free-icons'
import { AllowanceEditor, userLabel } from './AllowanceEditor'
import {
  active,
  amount,
  count,
  credits,
  date,
  duration,
  Icon,
  Modal,
  Panel,
  stamp,
  suffix,
} from './ui'
import type { Desk } from './ui'
import type { Detail } from './api'

type Props = { desk: Desk; d: Detail }
function Limits({ desk, d, close }: Props & { close: () => void }) {
  const limit = d.controls.limits
  const caps = desk.data.caps
  const before = limit.custom
    ? limit.credits + ' credits · ' + duration(limit.seconds)
    : 'Funded balance'
  return (
    <Modal title="Custom limits" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const form = new FormData(e.currentTarget)
          const credits = Number(form.get('credits'))
          const seconds = Math.round(Number(form.get('hours')) * 3600)
          desk.review({
            title: 'Set custom limits',
            target: d.team.label,
            before,
            after: credits + ' credits · ' + duration(seconds),
            impact:
              'These caps apply across periods. Reducing a limit requests a stop for active work. Existing holds can settle. No credits are added.',
            command: { action: 'limits', teamId: d.team.id, credits, seconds },
          })
        }}
      >
        <p>Restrict how much of the funded balance this team can use each period.</p>
        <div className="form-pair">
          <label>
            AI credit cap
            <input
              name="credits"
              type="number"
              required
              min={0}
              max={caps.credits}
              defaultValue={limit.credits}
            />
          </label>
          <label>
            Computer hour cap
            <input
              name="hours"
              type="number"
              required
              min={0}
              step="any"
              max={caps.seconds / 3600}
              defaultValue={limit.seconds / 3600}
            />
          </label>
        </div>
        <footer>
          {limit.custom && (
            <button
              type="button"
              onClick={() =>
                desk.review({
                  title: 'Remove custom limits',
                  target: d.team.label,
                  before,
                  after: 'Use the full funded balance',
                  impact:
                    'This team can use its remaining funded balance. No additional credits or time are added.',
                  command: { action: 'reset_limits', teamId: d.team.id },
                })
              }
            >
              Remove limits
            </button>
          )}
          <button className="primary">Review limits</button>
        </footer>
      </form>
    </Modal>
  )
}

function Meter({
  balance,
  tokens,
}: {
  balance: Detail['balances'][number]
  tokens?: number | null
}) {
  const b = balance
  const ai = b.unit === 'ai_nano_usd'
  const format = (n: number) => (ai ? credits(n) : duration(n))
  const label = ai ? 'AI credits' : 'Computer time'
  return (
    <div className="balance-meter">
      <h3>
        <Icon i={ai ? Coins01Icon : ComputerIcon} />
        {label}
      </h3>
      <div className="flex flex-wrap items-baseline gap-2">
        <strong className="metric">{b.unlimited ? 'Unlimited' : format(b.available)}</strong>
        {!b.unlimited && <span className="subtle">left of {format(b.included)}</span>}
      </div>
      {!b.unlimited && b.included > 0 && (
        <progress aria-label={label + ' available'} value={b.available} max={b.included} />
      )}
      <p>
        {amount(b.used, b.unit)} used · {amount(b.held, b.unit)} on hold
      </p>
      {b.unlimited && <small>{amount(b.available, b.unit)} saved for limited mode</small>}
      {!b.unlimited && !!b.unlimitedSpent && (
        <small>{amount(b.unlimitedSpent, b.unit)} of usage was covered by Unlimited</small>
      )}
      {ai && <small>{tokens == null ? 'Tokens unreported' : count(tokens) + ' tokens used'}</small>}
    </div>
  )
}

export function Allowance({ desk, d }: Props) {
  const { data } = desk
  const [mode, setMode] = useState<'edit' | 'limits' | undefined>(desk.edit ? 'edit' : undefined)
  const { gates, global, budget } = data
  const maxDays =
    budget.status === 'unconfigured'
      ? 31
      : Math.min(31, Math.floor((Date.parse(budget.end) - Date.parse(data.at)) / 86400_000))
  const period = d.periods.find((p) => p.periodId === d.usage?.periodId)
  const balances = d.balances.filter((b) => b.periodId === period?.periodId)
  const contact = d.contactId ?? d.members.find((m) => m.verified && m.role === 'ADMINISTRATOR')?.id
  const selected = d.members.find((m) => m.match)
  const seat = d.members.find((m) => m.id === d.seat)
  const hasUnlimited = balances.some((b) => b.unlimited)
  const limits = d.controls.limits
  const restriction = d.own
    ? 'You cannot change the allowance of a team you belong to.'
    : d.legacy
      ? 'Review legacy billing ownership before changing this allowance.'
      : period?.frozen
        ? 'This allowance is frozen. Review the billing case first.'
        : !contact || (d.seat && !seat?.verified)
          ? 'A verified billing administrator and member are required.'
          : undefined
  const blocked =
    ['stopped', 'outside_window'].includes(budget.status) ||
    (!period && maxDays < 1) ||
    (budget.status === 'unconfigured' && data.environment !== 'Fixture')
      ? 'Check the budget and funding window in Billing.'
      : !gates.enrollment ||
          !gates.all ||
          global.stops.enrollment ||
          global.stops.all ||
          d.controls.stops.all
        ? 'Enrollment is paused.'
        : d.suspended || active(d.controls.until) || active((selected ?? seat)?.until)
          ? 'Restore access before adding usage.'
          : undefined
  const close = () => setMode(undefined)
  if (selected && d.seat && selected.id !== d.seat)
    return (
      <Panel title="Personal allowance">
        <div className="padded space-y-3">
          <p>
            This workspace’s Personal seat belongs to another member. This user has no allowance
            here.
          </p>
          {seat && (
            <button onClick={() => desk.person(seat.id, d.team.id)}>
              View seat holder · {suffix(seat.id)}
            </button>
          )}
        </div>
      </Panel>
    )
  const canEdit = !restriction && (!blocked || hasUnlimited)
  const actionLabel = period
    ? balances.every((b) => b.unlimited)
      ? 'Edit usage'
      : 'Add usage'
    : 'Set up allowance'
  return (
    <Panel
      title="Personal allowance"
      className="allowance"
      aside={
        <div className="flex flex-wrap items-center gap-2">
          {period && <span className="subtle mr-2">Ends {date(period.end)}</span>}
          {!restriction && (
            <button
              className="primary"
              disabled={!canEdit || desk.loading}
              onClick={() => setMode('edit')}
            >
              <Icon i={Add01Icon} size={16} />
              {actionLabel}
            </button>
          )}
        </div>
      }
    >
      {balances.length > 0 ? (
        <div className="meter-pair">
          {balances.map((b) => (
            <Meter key={b.id} balance={b} tokens={d.usage?.tokens} />
          ))}
        </div>
      ) : (
        <p className="padded">
          No active allowance. Set up AI credits and Computer time for one member.
        </p>
      )}
      {(restriction || blocked) && <p className="callout mx-5 mb-4">{restriction || blocked}</p>}
      {d.accountRevision > 0 && (
        <div className="action-bar">
          <div>
            {seat && <strong>{userLabel(seat)}</strong>}
            {period && (
              <small>
                {date(period.start)} – {date(period.end)} ·{' '}
                {d.usage?.lastRun
                  ? (d.usage.runs === 1 ? '1 run' : count(d.usage.runs) + ' runs') +
                    ' · Last run ' +
                    stamp(d.usage.lastRun)
                  : 'No runs yet'}
              </small>
            )}
            {limits.custom && (
              <small>
                Custom limits · {limits.credits} credits · {duration(limits.seconds)}
              </small>
            )}
          </div>
          {!restriction && !hasUnlimited && (
            <button className="ghost" onClick={() => setMode('limits')}>
              <Icon i={Settings02Icon} size={16} /> Custom limits
            </button>
          )}
        </div>
      )}
      {mode === 'limits' && <Limits desk={desk} d={d} close={close} />}
      {mode === 'edit' && canEdit && contact && (
        <AllowanceEditor
          desk={desk}
          d={d}
          close={close}
          maxDays={maxDays}
          contact={contact}
          blocked={blocked}
          reviewLimits={() => setMode('limits')}
        />
      )}
    </Panel>
  )
}
