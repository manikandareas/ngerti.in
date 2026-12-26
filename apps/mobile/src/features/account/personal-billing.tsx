import { openBrowserAsync } from 'expo-web-browser'
import { useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'

import { useSession, useTeamQuery } from '../../api/hooks'
import { queryClient } from '../../api/queries'
import { copy } from '../../copy'
import { Heading, Row } from '../../kit/rows'

import { keyOf, teamPath } from './query'

import type { PersonalBillingSummary } from '../../../../web/src/api/personal-billing'

const path = (team: string) => teamPath(team) + '/cloud/billing'

function status(data: PersonalBillingSummary) {
  const words = copy().usage.billing
  if (data.orders.some((item) => item.delivery === 'review')) return words.review
  if (data.orders.some((item) => item.delivery === 'held')) return words.held
  if (data.failed || data.status === 'past_due' || data.status === 'unpaid') return words.failed
  if (data.pending) return words.pending
  if (data.orders[0]?.delivery === 'reversed') return words.reversed
  if (data.status === 'active' && data.periodEnd)
    return [
      data.cancelAtEnd ? words.ends : words.renews,
      new Date(data.periodEnd).toLocaleDateString(),
    ].join(' ')
  return data.canCheckout ? undefined : words.paused
}

export function PersonalBilling() {
  const session = useSession()
  const query = useTeamQuery({
    key: keyOf('personal-billing'),
    secret: true,
    read: (api, team) => api.get<PersonalBillingSummary | null>(path(team)),
  })
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const pending = useRef<{ resume?: () => void } | null>(null)
  const words = copy().usage.billing

  useEffect(() => {
    setBusy(false)
    setFailed(false)
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') pending.current?.resume?.()
    })
    return () => {
      listener.remove()
      pending.current = null
    }
  }, [session])

  const data = query.data
  if (!session || !data || query.isError) return null

  async function run(target: 'portal' | 'checkout' | 'refresh') {
    if (!session || pending.current) return
    const { api, server } = session
    const base = path(server.teamId)
    setBusy(true)
    setFailed(false)
    const lock: { resume?: () => void } = {}
    pending.current = lock

    function finish(error: boolean) {
      if (pending.current !== lock) return
      pending.current = null
      setFailed(error)
      setBusy(false)
    }
    async function refresh() {
      delete lock.resume
      try {
        const result = await api.send<PersonalBillingSummary | null>('POST', base + '/refresh', {})
        if (pending.current !== lock) return
        queryClient.setQueryData(keyOf('personal-billing')(server.id, server.teamId), result)
        await queryClient.invalidateQueries({ queryKey: keyOf('cloud')(server.id, server.teamId) })
        finish(false)
      } catch {
        finish(true)
      }
    }
    if (target === 'refresh') return refresh()
    try {
      const page = await api.send<{ url: string }>('POST', base + '/' + target, {})
      if (pending.current !== lock) return
      const url = new URL(page.url)
      if (url.origin !== 'https://sandbox.polar.sh' || url.username || url.password)
        throw new Error('Invalid billing destination')
      const result = await openBrowserAsync(url.href)
      if (pending.current !== lock) return
      // Android resolves when the tab opens. iOS resolves after it closes.
      if (result.type === 'opened') lock.resume = () => void refresh()
      else await refresh()
    } catch {
      finish(true)
    }
  }

  return (
    <>
      <Heading>Ngertiin Personal · Sandbox</Heading>
      <Row title="Rp149.000" note={words.plan} lines={4} />
      {data.canCheckout && (
        <Row
          title={data.pending ? words.resume : words.checkout}
          onPress={busy ? undefined : () => void run('checkout')}
        />
      )}
      {data.portal && (
        <Row title={words.portal} onPress={busy ? undefined : () => void run('portal')} />
      )}
      <Row
        title={words.check}
        note={failed ? words.error : status(data)}
        lines={3}
        onPress={busy ? undefined : () => void run('refresh')}
      />
    </>
  )
}
