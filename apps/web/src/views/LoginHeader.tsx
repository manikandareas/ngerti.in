import { t } from '../i18n'

import { Heading, Panorama } from './onboarding/Artwork'

import type { AccountSummary } from '../types'
import type { ReactNode } from 'react'

export function LoginHeader({
  step,
  accounts,
  email,
  notice,
  adding,
}: {
  step: 'start' | 'code' | 'mfa'
  accounts: AccountSummary[]
  email: string
  notice?: string
  adding: boolean
}) {
  let title = t('Welcome to Ngertiin')
  let subtitle: ReactNode = t('Sign in to join your team or create a workspace.')

  if (step === 'code') {
    const [before, after] = t('Enter the 6-digit code sent to {email}.').split('{email}')

    title = t('Check your email')
    subtitle = (
      <>
        {before}
        <strong className="font-medium text-main">{email}</strong>
        {after}
      </>
    )
  } else if (step === 'mfa') {
    title = t('Verify your identity')
    subtitle = null
  } else if (notice) {
    title = t('Sign in again')
    subtitle = notice
  } else if (adding) {
    title = t('Add an account')
    subtitle = t('You can switch back to your other accounts at any time.')
  } else if (accounts.length) {
    title = t('Welcome back')
    subtitle = t('Choose an account or sign in with another one.')
  }

  return (
    <>
      <Panorama scene={step} />
      <div className={step === 'mfa' ? 'mb-2 mt-5' : 'mb-6 mt-5'}>
        <Heading title={title} />
        {subtitle && (
          <p className="mt-2 text-[14.5px] leading-relaxed text-secondary [overflow-wrap:anywhere]">
            {subtitle}
          </p>
        )}
      </div>
    </>
  )
}
