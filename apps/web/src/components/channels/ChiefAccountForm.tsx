import { t } from '../../i18n'
import {
  FirstAccount,
  FirstChatRuntimeSelect,
} from '../../views/onboarding/setup/FirstChatRuntimeSelect'
import { RequestAccess } from '../cloud/CloudNotice'
import { Button } from '../ui/button'

import type { useFirstChatRuntimes } from '../../views/onboarding/setup/useFirstChatRuntimes'
import type { useAddAgent } from '../agent/panel/useAddAgent'

type Accounts = ReturnType<typeof useFirstChatRuntimes>
type Account = Accounts['available'][number]

function AccountNote({
  managed,
  issue,
  selectable,
}: {
  managed: boolean
  issue?: string
  /** There is an account to check, chosen already or on offer. */
  selectable: boolean
}) {
  if (managed)
    return (
      <p>
        {t('Opening a chat uses no AI credits. Computer time counts while awake, even when idle.')}
      </p>
    )
  if (issue)
    return (
      <p role="status" className="rounded-xl bg-surface-sunken px-3 py-2.5 text-left">
        {issue}
      </p>
    )

  return (
    <p>
      {selectable
        ? t('Check the account before starting your first chat.')
        : t('Connect an account to get started')}
    </p>
  )
}

function AccountChoice({
  bound,
  options,
  offerId,
  managed,
  active,
  onSelect,
  busy,
}: {
  bound: boolean
  options: Account[]
  offerId?: string
  managed: boolean
  active?: Account
  onSelect: (id: string) => void
  busy: boolean
}) {
  const several = offerId !== undefined || options.length > 1 || (!active && options.length > 0)

  if (!bound && several)
    return (
      <FirstChatRuntimeSelect
        runtimes={options}
        offerId={offerId}
        managed={managed}
        active={active}
        onValueChange={onSelect}
        disabled={busy}
      />
    )
  if (!active) return null

  return (
    <div className="rounded-xl border border-line-control px-3 py-2.5">
      <FirstAccount runtime={active} choices={options} />
    </div>
  )
}

/** Picks the account a Bot's first chat runs on, then starts it. */
export function ChiefAccountForm({
  teamId,
  accounts: { available: options, issue, cloud, offer },
  add,
  bound,
  managed,
  active,
  onSelect,
  busy,
  onStart,
}: {
  teamId: string
  accounts: Accounts
  add: ReturnType<typeof useAddAgent>
  /** The Bot is tied to its account already, so there is nothing to pick. */
  bound: boolean
  managed: boolean
  active?: Account
  onSelect: (id: string) => void
  busy: boolean
  onStart: () => void
}) {
  return (
    <div className="mb-3 w-full max-w-[440px] space-y-3 text-sm text-secondary">
      {add.dialog}
      {cloud.data && <RequestAccess teamId={teamId} summary={cloud.data} />}
      {cloud.isError && (
        <Button type="button" variant="ghost" onClick={() => void cloud.refetch()}>
          {t('Retry loading Cloud access')}
        </Button>
      )}
      <AccountNote managed={managed} issue={issue} selectable={Boolean(active ?? offer)} />
      <AccountChoice
        bound={bound}
        options={options}
        offerId={offer?.connectionId}
        managed={managed}
        active={active}
        onSelect={onSelect}
        busy={busy}
      />
      {offer && (
        <Button type="button" size="sm" variant="ghost" onClick={add.control.onAddAgent}>
          {t('Connect account')}
        </Button>
      )}
      {offer || options.length > 0 ? (
        <Button
          className="w-full min-h-10"
          disabled={(!active && !managed) || busy}
          onClick={onStart}
        >
          {t('Start chat')}
        </Button>
      ) : (
        <Button className="w-full min-h-10" onClick={add.control.onAddAgent}>
          {t('Connect account')}
        </Button>
      )}
    </div>
  )
}
