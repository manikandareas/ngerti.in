import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'

import { locale, t } from '../../i18n'
import { openWorkspaceExternal, workspaceDesktopBridge } from '../../workspace-oauth'
import { request } from '../../workspace-request'
import { Button } from '../ui/button'

import { dateTime } from './format'

import type { PersonalBillingSummary } from '../../api/personal-billing'

const money = new Intl.NumberFormat(locale, {
  style: 'currency',
  currency: 'IDR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})
const amount = (cents: number) => money.format(cents / 100)

function billingStatus(data: PersonalBillingSummary) {
  if (data.orders.some((order) => order.delivery === 'held'))
    return t('Refund received. Waiting for pending usage to settle.')
  if (data.orders.some((order) => order.delivery === 'review'))
    return t('This payment needs review. Contact support with your receipt.')
  if (data.pending && data.canCheckout)
    return t('Payment incomplete. Continue checkout to try again.')
  if (data.pending) return t('Waiting for payment confirmation.')
  if (!data.status && !data.canCheckout)
    return t('Checkout is unavailable while a plan is funded or billing is paused.')
  if (data.failed) return t('Payment failed. Try checkout again.')
  if (data.status === 'past_due' || data.status === 'unpaid')
    return t('Payment failed. Update your payment method in Polar.')
  if (data.orders[0]?.delivery === 'reversed') return t('Payment refunded.')
  if (data.cancelAtEnd && data.periodEnd)
    return t('Renewal canceled. Subscription ends {date}.', { date: dateTime(data.periodEnd) })
  if (data.status === 'active' && data.periodEnd)
    return t('Renews on {date}.', { date: dateTime(data.periodEnd) })
  if (data.status === 'canceled') return t('Subscription ended.')
  if (data.status) return data.status.replaceAll('_', ' ')

  return t('Renews monthly until canceled. Review tax and the total in Polar before paying.')
}

export function PersonalBilling({ teamId, userId }: { teamId: string; userId: string }) {
  const client = useQueryClient()
  const path = `/teams/${encodeURIComponent(teamId)}/cloud/billing`
  const returnKey = `polar-return:${teamId}:${userId}`
  const query = useQuery({
    queryKey: ['cloud', teamId, userId, 'billing'],
    queryFn: ({ signal }) =>
      request<PersonalBillingSummary | null>(path, 'GET', undefined, 15000, signal),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: 'always',
    refetchInterval: ({ state }) => (state.data?.pending ? 10000 : false),
  })
  const sandbox = query.data?.sandbox !== false
  const action = useMutation({
    networkMode: 'always',
    mutationFn: async (target: 'checkout' | 'portal' | 'refresh') => {
      if (target === 'refresh') await request(`${path}/refresh`, 'POST', {})
      else {
        const page = await request<{ url: string }>(`${path}/${target}`, 'POST', {})

        const url = new URL(page.url)

        if (
          url.origin !== (sandbox ? 'https://sandbox.polar.sh' : 'https://polar.sh') ||
          url.username ||
          url.password
        )
          throw new Error('Invalid billing destination')
        if (!workspaceDesktopBridge()) {
          // Safari can block a new tab after the checkout request finishes.
          sessionStorage.setItem(returnKey, 'pending')
          window.location.assign(url.href)

          return
        }
        await openWorkspaceExternal(url.href)
      }
      await query.refetch()
      await client.invalidateQueries({ queryKey: ['cloud', teamId, userId, 'summary'] })
    },
  })
  const { mutate } = action

  useEffect(() => {
    function checkReturn() {
      if (!sessionStorage.getItem(returnKey)) return
      sessionStorage.removeItem(returnKey)
      mutate('refresh')
    }

    checkReturn()
    window.addEventListener('pageshow', checkReturn)

    return () => window.removeEventListener('pageshow', checkReturn)
  }, [mutate, returnKey])
  const data = query.data

  if (query.isError)
    return (
      <Button variant="ghost" onClick={() => void query.refetch()}>
        {t('Retry billing')}
      </Button>
    )
  if (!data) return null

  return (
    <section className="space-y-3 rounded-xl border border-subtle p-4 text-[13px] text-main">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-medium">Ngertiin Personal{sandbox && ` · ${t('Sandbox')}`}</h2>
        <span>{t('{price} / month', { price: amount(14900000) })}</span>
      </div>
      <p>
        {sandbox
          ? t(
              '60 Computer hours and 150 AI credits per month. Test payments add quota only in this sandbox.',
            )
          : t('60 Computer hours and 150 AI credits per month.')}
      </p>
      <p role="status" className="text-secondary">
        {billingStatus(data)}
      </p>
      <div className="flex flex-wrap gap-2">
        {data.canCheckout && (
          <Button size="sm" disabled={action.isPending} onClick={() => action.mutate('checkout')}>
            {data.pending
              ? t('Continue checkout')
              : sandbox
                ? t('Test checkout')
                : t('Subscribe with Polar')}
          </Button>
        )}
        {data.portal && (
          <Button
            size="sm"
            variant="secondary"
            disabled={action.isPending}
            onClick={() => action.mutate('portal')}
          >
            {t('Manage subscription')}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={action.isPending}
          onClick={() => action.mutate('refresh')}
        >
          {t('Check payment status')}
        </Button>
      </div>
      {action.isError && (
        <p role="alert" className="text-warning">
          {t('Could not reach Polar. Check payment status before trying again.')}
        </p>
      )}
      {data.orders.length > 0 && (
        <details>
          <summary className="cursor-pointer">{t('Payment history')}</summary>
          {data.orders.map((item) => (
            <div key={item.id} className="mt-3 space-y-1 text-secondary">
              <p>
                {dateTime(item.date)} · {item.status.replaceAll('_', ' ')} · {amount(item.total)}
              </p>
              <p>
                {t('Tax')} {amount(item.tax)} {item.receipt && ` · ${item.receipt}`}
              </p>
              {item.refunded > 0 && (
                <p>
                  {t('Refunded')} {amount(item.refunded)}
                </p>
              )}
              {item.retry && (
                <p>
                  {t('Next payment attempt')} · {dateTime(item.retry)}
                </p>
              )}
            </div>
          ))}
        </details>
      )}
    </section>
  )
}
