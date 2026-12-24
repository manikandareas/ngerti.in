import type { Account, Demo, Translate } from './scenarios'

export const team = 'Studio Pagi'
export const reference = 'NG-7H4K-92QF'
export const format = (t: Translate, value: number) =>
  value.toLocaleString(t('id-ID', 'en-US'), { maximumFractionDigits: 4 })
export const accountName = (t: Translate, account: Account) =>
  account === 'cloud' ? 'Ngertiin AI' : t('OpenAI pribadi', 'Personal OpenAI')
export const computerName = (t: Translate, account: Account) =>
  account === 'local' ? 'MacBook Air' : t('Komputer pribadi', 'Private Computer')
export const expiry = (t: Translate) => t('1 Jan 2027, 00.00 WITA', 'Jan 1, 2027, 00:00 WITA')
export const quotaLabel = (t: Translate, seconds: number) => {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)

  return (
    [hours && String(hours) + t(' jam', 'h'), minutes && String(minutes) + t(' mnt', 'm')]
      .filter(Boolean)
      .join(' ') || t('0 jam', '0h')
  )
}

function callUsage({ bill, account, settled }: Demo) {
  const own = account !== 'cloud'
  const uncertain = !settled && (bill === 'pending' || bill === 'stopped' || bill === 'running')
  const held = !own && uncertain ? 1.8 : 0
  const cost = {
    ready: 0,
    done: 0.42,
    stopped: settled ? 0.12 : 0,
    pending: settled ? 0.42 : 0,
    running: 0,
    limit: 10,
  }[bill]
  const seconds = { ready: 0, done: 252, stopped: 83, pending: 252, running: 83, limit: 854 }[bill]

  return { cost: own ? 0 : cost, held, seconds: account === 'local' ? 0 : seconds }
}

export function balance(demo: Demo) {
  const { issue, low, t, recovery } = demo
  const { cost, held, seconds } = callUsage(demo)
  const expired = issue === 'expired'
  const empty = issue === 'empty' || (issue === 'routine' && recovery === 'blocked')
  let available = 104 - held - cost

  const remaining = (100 - low) / 100

  if (issue === 'low' && !demo.lowTime) available = 150 * remaining
  if (empty || expired) available = 0
  let time = 42 * 3600 - seconds

  if (issue === 'low' && demo.lowTime) time = 60 * 3600 * remaining
  if (expired || issue === 'time') time = 0

  return {
    available,
    time,
    seconds,
    held,
    expired,
    empty,
    credits: format(t, available),
    hours: quotaLabel(t, time),
    cost,
    debit: format(t, cost),
  }
}
