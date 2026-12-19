import { useState } from 'react'

import { accountName, backendLabel } from '../app/accounts'
import { chooseAccount } from '../app/chooseAccount'
import { Avatar } from '../components/Avatar'
import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'

import type { AccountSummary } from '../types'

/** The accounts still signed in on this computer, to continue as one without signing in. */
export function LoginAccounts({
  accounts,
  onChoose,
}: {
  accounts: AccountSummary[]
  onChoose?: (account: AccountSummary) => void
}) {
  const [busy, setBusy] = useState<string | null>(null)
  // Accounts signed out here because they have to sign in again.
  const [gone, setGone] = useState<string[]>([])
  const shown = accounts.filter((a) => !gone.includes(a.key))

  if (shown.length === 0) return null

  async function choose(account: AccountSummary) {
    if (onChoose) return onChoose(account)
    setBusy(account.key)
    try {
      const outcome = await chooseAccount(account, 'signIn')

      if (outcome === 'signInAgain') setGone((keys) => [...keys, account.key])
    } catch (e) {
      toast.apiError(t('Could not switch accounts'), e)
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="w-full mb-6">
      <p className="text-[12px] text-tertiary mb-2">{t('Signed in on this computer')}</p>
      <ul className="flex flex-col gap-1.5">
        {shown.map((account) => {
          const name = accountName(account)
          const backend = backendLabel(account.api)

          return (
            <li key={account.key}>
              <Button
                variant="plain"
                disabled={busy !== null}
                onClick={() => void choose(account)}
                className="titlebar-no-drag w-full flex items-center gap-3 p-3 rounded-xl border border-line-control bg-surface-sheet text-left hover:bg-state-hover disabled:opacity-60"
              >
                <Avatar
                  userId={account.userInfo?.id}
                  src={account.userInfo?.avatarURL}
                  name={name}
                  size={32}
                  className="rounded-full !shadow-none flex-shrink-0"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium text-main">{name}</span>
                  <span className="block truncate text-[12px] text-tertiary">
                    {backend
                      ? `${account.userInfo?.email ?? ''} · ${backend}`
                      : account.userInfo?.email}
                  </span>
                </span>
              </Button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
