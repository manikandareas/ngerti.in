import { locale, t } from '../../i18n'

import type { CloudEntry, CloudMeter, CloudSummary, CloudUnit } from '../../api/cloud'

const digits = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 })
const precise = new Intl.NumberFormat(locale, { maximumFractionDigits: 7 })

export const number = (n: number) => digits.format(n)
export const creditAmount = (nanoUsd: number) => nanoUsd / 10_000_000
export const credits = (value: number, exact = false) => {
  const amount = creditAmount(value)

  if (exact) return precise.format(amount)
  if (amount > 0 && amount < 0.01) return `<${number(0.01)}`

  return number(amount)
}
export function duration(seconds: number) {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const rest = seconds % 60

  return [
    hours ? t('{n}h', { n: hours }) : '',
    minutes ? t('{n}m', { n: minutes }) : '',
    rest || !seconds ? t('{n}s', { n: rest }) : '',
  ]
    .filter(Boolean)
    .join(' ')
}
export const units = (unit: CloudUnit, amount: number, exact = false) =>
  unit === 'computer_seconds' ? duration(amount) : t('{n} credits', { n: credits(amount, exact) })
export function remaining(meter: CloudMeter) {
  if (meter.unlimited) return t('Unlimited')

  return meter.unit === 'computer_seconds' ? duration(meter.available) : credits(meter.available)
}
export function finiteUsage(meter: CloudMeter) {
  const covered = meter.unlimitedSpent ?? 0
  const included = meter.included - covered
  const percent = included ? Math.floor((100 * (meter.spent - covered)) / included) : 0

  return { included, percent }
}
export const dateTime = (at: string) =>
  new Date(at).toLocaleString(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  })
export const sourceName = (source: CloudEntry['source']) =>
  ({ chat: t('Chat'), task: t('Task'), routine: t('Routine'), computer: t('Computer') })[source]
export const meter = (summary: CloudSummary, unit: CloudUnit) =>
  summary.meters.find((m) => m.unit === unit)
export function recovery(summary: CloudSummary, composing = false) {
  if (summary.seat === 'suspended')
    return t('Cloud work is paused. Contact your workspace administrator.')
  if (summary.trial === 'pending')
    return t('Your workspace is ready. Your 30-day trial starts when Ngertiin activates access.')
  if (summary.trial === 'granted' && summary.seat === 'expired')
    return t('Your free trial ended. You have not been charged.')
  if (summary.seat === 'expired')
    return t('This allowance has expired. Ask your administrator about renewal.')
  if (summary.seat === 'unassigned')
    return summary.accessRequested
      ? t('Access requested. Your administrator will review it.')
      : t('No Cloud seat assigned. You can use your own setup.')
  if (summary.seat === 'unfunded')
    return t('No active allowance. Contact your workspace administrator.')
  if (summary.stoppedRun?.reason === 'stopping')
    return t('Stopping the last run. Wait for confirmation before trying again.')

  return allowanceIssue(summary, composing)
}

function allowanceIssue(summary: CloudSummary, composing: boolean) {
  return aiIssue(summary) ?? computerTimeIssue(summary) ?? readinessIssue(summary, composing)
}

function aiIssue(summary: CloudSummary) {
  if (summary.capabilities.aiFunded) return
  const ai = meter(summary, 'ai_nano_usd')

  if (ai?.held) return t('Usage is pending. Check your balance after it is confirmed.')
  if (ai?.posted) return t('This AI allowance is restricted. Contact your administrator.')

  return t('AI credits used up. Choose another account or contact your administrator.')
}

function computerTimeIssue(summary: CloudSummary) {
  const computer = meter(summary, 'computer_seconds')

  if (
    computer?.unlimited ||
    computer?.available ||
    ['ready', 'running', 'provisioning'].includes(summary.computer?.state ?? '')
  )
    return
  if (computer?.held) return t('Usage is pending. Check your balance after it is confirmed.')
  if (computer?.posted)
    return t('This Computer allowance is restricted. Contact your administrator.')

  return t('Computer time used up. Choose another computer or contact your administrator.')
}

/** An authored Send is what starts or resumes the Computer. */
export const sendStartsComputer = (summary: CloudSummary) =>
  summary.actions.provision && !summary.offer?.runtimeId

function readinessIssue(summary: CloudSummary, composing: boolean) {
  if (!summary.actions.managedAI)
    return t('Ngertiin AI is unavailable. You can choose another account.')
  if (composing && sendStartsComputer(summary)) return
  if (summary.computer?.state === 'paused')
    return t('Your private Computer is paused. No time is being used.')
  if (!summary.offer?.runtimeId)
    return composing
      ? t('Your private Computer is not ready. Your draft will stay here.')
      : t('Your private Computer is not ready.')
}

export function noticeReason(reason: string) {
  if (reason === 'cloud_capacity_unavailable')
    return t(
      'Your Routine paused because its Computer was unavailable. Review the Computer before resuming.',
    )
  if (reason === 'ai_consent_required')
    return t('Review AI processing before resuming this Routine.')
  if (reason === 'managed_ai_exhausted') return t('Your Routine paused because AI credits ran out.')
  if (reason === 'computer_quota_reached')
    return t('Your Routine paused because Computer time ran out.')
  if (reason === 'usage_pending')
    return t('Your Routine paused while earlier usage is being confirmed.')

  return t('Check your Cloud access before resuming this Routine.')
}
