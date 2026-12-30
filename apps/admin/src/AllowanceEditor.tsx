import { useState } from 'react'
import { Coins01Icon, ComputerIcon } from '@hugeicons/core-free-icons'
import { Icon, Modal, amount, duration, stamp, suffix } from './ui'
import type { Desk } from './ui'
import type { Detail } from './api'

type Balance = Detail['balances'][number]
type Draft = { value: number; unlimited: boolean }
const credit = 10_000_000

function Quantity({
  ai,
  desk,
  draft,
  change,
  adding,
  locked,
}: {
  ai: boolean
  desk: Desk
  draft: Draft
  change: (draft: Draft) => void
  adding: boolean
  locked: boolean
}) {
  const [unit, setUnit] = useState(ai ? 'credits' : 'hours')
  const [raw, setRaw] = useState(String(ai ? draft.value : draft.value / 3600))
  const { caps } = desk.data
  const label = ai ? 'AI credits' : 'Computer time'
  const max = ai ? caps.credits : caps.seconds
  const inTokens = ai && unit !== 'credits'
  const tariff = caps.tariff[unit as keyof typeof caps.tariff]
  const scale = ai ? (inTokens ? tariff / credit : 1) : unit === 'hours' ? 3600 : 60
  function type(value: string) {
    const n = Number(value)
    setRaw(value)
    const converted = inTokens ? Math.ceil((n * tariff) / credit) : Math.round(n * scale)
    change({ ...draft, value: converted })
  }
  function selectUnit(next: string) {
    setUnit(next)
    let n = draft.value
    if (!ai) n /= next === 'hours' ? 3600 : 60
    else if (next !== 'credits')
      n = Math.floor((n * credit) / caps.tariff[next as keyof typeof caps.tariff])
    setRaw(String(n))
  }
  const options = ai ? [10, 50, 150] : unit === 'minutes' ? [15, 30, 60] : [1, 5, 10]
  return (
    <fieldset className="quantity">
      <div className="flex items-center justify-between gap-2">
        <h3>
          <Icon i={ai ? Coins01Icon : ComputerIcon} size={17} />
          {label}
        </h3>
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            aria-label={label + ' unlimited'}
            checked={draft.unlimited}
            disabled={locked && !draft.unlimited}
            onChange={(e) => change({ ...draft, unlimited: e.target.checked })}
          />
          <span aria-hidden="true" /> Unlimited
        </label>
      </div>
      {!draft.unlimited && (
        <>
          <div className="amount-input">
            <input
              type="number"
              min={0}
              max={inTokens ? Math.floor((max * credit) / tariff) : max / scale}
              step={ai ? 1 : 'any'}
              inputMode={ai ? 'numeric' : 'decimal'}
              aria-label={label}
              value={raw}
              placeholder="0"
              onFocus={(e) => e.target.select()}
              onChange={(e) => type(e.target.value)}
            />
            <select
              aria-label={label + ' unit'}
              value={unit}
              onChange={(e) => selectUnit(e.target.value)}
            >
              {ai ? (
                <>
                  <option value="credits">Credits</option>
                  <option value="input">Input tokens</option>
                  <option value="output">Output tokens</option>
                  <option value="cached">Cached tokens</option>
                </>
              ) : (
                <>
                  <option value="hours">Hours</option>
                  <option value="minutes">Minutes</option>
                </>
              )}
            </select>
          </div>
          {inTokens ? (
            <small aria-live="polite">
              {draft.value} {draft.value === 1 ? 'credit' : 'credits'} at the Flash v1 rate, rounded
              up. Tokens are converted to shared AI credits.
            </small>
          ) : (
            <div className="presets">
              {options.map((preset) => {
                const delta = preset * scale
                const next = adding ? draft.value + delta : delta
                return (
                  <button
                    type="button"
                    key={preset}
                    disabled={next > max}
                    onClick={() => {
                      const value = String(next / scale)
                      setRaw(value)
                      change({ ...draft, value: next })
                    }}
                  >
                    {adding ? '+' : ''}
                    {preset}
                    {ai ? ' cr' : unit === 'minutes' ? 'm' : 'h'}
                  </button>
                )
              })}
              <small>Max {ai ? caps.credits + ' cr' : caps.seconds / 3600 + 'h'} per change</small>
            </div>
          )}
        </>
      )}
      {draft.unlimited && (
        <small>
          No personal {ai ? 'credit' : 'time'} cap for this period. Usage is still tracked.
        </small>
      )}
    </fieldset>
  )
}

const available = (balance: Balance | undefined, draft?: Draft) => {
  if (!balance) return '—'
  if (draft?.unlimited ?? balance.unlimited) return 'Unlimited'
  const scale = balance.unit === 'ai_nano_usd' ? credit : 1
  return amount(balance.available + (draft?.value ?? 0) * scale, balance.unit)
}
export const userLabel = (m: Detail['members'][number]) => m.email + ' · ' + suffix(m.id)

export function AllowanceEditor({
  desk,
  d,
  close,
  maxDays,
  contact,
  blocked,
  reviewLimits,
}: {
  desk: Desk
  d: Detail
  close: () => void
  maxDays: number
  contact: string
  blocked?: string
  reviewLimits: () => void
}) {
  const period = d.periods.find((p) => p.periodId === d.usage?.periodId)
  const balances = d.balances.filter((b) => b.periodId === period?.periodId)
  const ai = balances.find((b) => b.unit === 'ai_nano_usd')
  const time = balances.find((b) => b.unit === 'computer_seconds')
  const recipient = d.seat ?? d.members.find((m) => m.match)?.id
  const members = d.members.filter((m) => m.verified && (!recipient || m.id === recipient))
  const [userId, setUserId] = useState(members.length === 1 ? members[0]!.id : '')
  const [days, setDays] = useState(Math.min(30, maxDays))
  const [aiDraft, setAI] = useState<Draft>({ value: 0, unlimited: !!ai?.unlimited })
  const [timeDraft, setTime] = useState<Draft>({ value: 0, unlimited: !!time?.unlimited })
  const member = members.find((m) => m.id === userId)
  const unlimitedAI = aiDraft.unlimited
  const unlimitedComputer = timeDraft.unlimited
  const addAI = unlimitedAI ? 0 : aiDraft.value
  const seconds = unlimitedComputer ? 0 : timeDraft.value
  const changed = !!(
    addAI ||
    seconds ||
    unlimitedAI !== !!ai?.unlimited ||
    unlimitedComputer !== !!time?.unlimited
  )
  const increase =
    addAI || seconds || (unlimitedAI && !ai?.unlimited) || (unlimitedComputer && !time?.unlimited)
  const limits = d.controls.limits
  const conflict =
    limits.custom &&
    ((addAI > 0 && (ai?.included ?? 0) / credit + addAI > limits.credits) ||
      (seconds > 0 && (time?.included ?? 0) + seconds > limits.seconds))
  const afterAI = ai ? available(ai, aiDraft) : unlimitedAI ? 'Unlimited' : String(addAI) + ' cr'
  const afterTime = time
    ? available(time, timeDraft)
    : unlimitedComputer
      ? 'Unlimited'
      : duration(seconds)
  const error = conflict
    ? 'Remove or raise the custom limits first.'
    : increase && blocked
      ? blocked
      : ''
  const title = period ? 'Update allowance' : 'Set up allowance'
  return (
    <Modal title={title} close={close} className="allowance-editor">
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!member || error || !changed) return
          const fields = {
            teamId: d.team.id,
            userId,
            accountRevision: d.accountRevision,
            credits: addAI,
            seconds,
            unlimitedAI,
            unlimitedComputer,
          }
          const before = period
            ? available(ai) + ' AI · ' + available(time) + ' Computer'
            : 'No active allowance'
          const after = afterAI + ' AI · ' + afterTime + ' Computer'
          desk.review({
            title,
            target: userLabel(member) + ' · ' + d.team.label,
            before,
            after:
              after +
              (period
                ? ' until ' + stamp(period.end)
                : ' for ' + days + (days === 1 ? ' day' : ' days')),
            impact:
              (period
                ? 'Updates this period only. Existing reservations can settle.'
                : 'Starts now. Billing contact · Member ' +
                  suffix(contact) +
                  '. No payment or Computer is started.') +
              (unlimitedAI || unlimitedComputer
                ? ' Unlimited usage still follows the platform budget and per-run limits.'
                : ''),
            command: period
              ? { ...fields, action: 'adjust_allowance', periodId: period.periodId }
              : { ...fields, action: 'grant', days, contactId: contact },
          })
        }}
      >
        {period ? (
          <div className="editor-target">
            <strong>{member && userLabel(member)}</strong>
            <small>
              {d.team.label} · Ends {stamp(period.end)}
            </small>
          </div>
        ) : (
          <div className="form-pair">
            <label>
              Recipient
              <select
                disabled={!!recipient}
                value={userId}
                required
                onChange={(e) => setUserId(e.target.value)}
              >
                <option value="" disabled>
                  Select a member
                </option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {userLabel(m)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Duration in days
              <input
                type="number"
                required
                min={1}
                max={maxDays}
                value={days || ''}
                onChange={(e) => setDays(Number(e.target.value))}
              />
            </label>
          </div>
        )}
        <div>
          <p>
            {period
              ? 'Add to the current balance or switch on Unlimited.'
              : 'Choose the starting balance for this workspace.'}
          </p>
          {limits.custom && (
            <small>
              Custom limits · {limits.credits} credits and {duration(limits.seconds)}. Remove limits
              to use Unlimited.{' '}
              <button className="row-link" type="button" onClick={reviewLimits}>
                Review limits
              </button>
            </small>
          )}
        </div>
        <Quantity
          ai
          draft={aiDraft}
          change={setAI}
          desk={desk}
          adding={!!period}
          locked={limits.custom}
        />
        <Quantity
          ai={false}
          draft={timeDraft}
          change={setTime}
          desk={desk}
          adding={!!period}
          locked={limits.custom}
        />
        <div className="balance-preview" aria-live="polite">
          <h3>{period ? 'Available after update' : 'Starting balance'}</h3>
          <div>
            <span>AI credits</span>
            <strong>
              {period && <small>{available(ai)} → </small>}
              {afterAI}
            </strong>
          </div>
          <div>
            <span>Computer time</span>
            <strong>
              {period && <small>{available(time)} → </small>}
              {afterTime}
            </strong>
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={!member || !changed || !!error || desk.loading}>
            Review changes
          </button>
        </footer>
      </form>
    </Modal>
  )
}
