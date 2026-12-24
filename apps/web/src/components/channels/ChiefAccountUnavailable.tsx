import { t } from '../../i18n'
import { firstChatIssue } from '../../views/onboarding/setup/firstChatIssue'
import { RuntimeLoginDialog } from '../../views/settings/RuntimeLoginDialog'
import { Button } from '../ui/button'

import { PendingComputer } from './PendingComputer'

import type { RuntimeInstance } from '../../types/runtime'

function unavailableReason(target?: RuntimeInstance, connectionId?: string) {
  if (!target) return t('This computer is unavailable.')
  if (!connectionId) return t('Reconnect the account used by this Bot.')
  const issue = firstChatIssue([target], connectionId)

  if (issue !== undefined) return issue
  const personal = target.chat?.keys.some(
    (key) => key.connectionId === connectionId && key.scope === 'personal',
  )

  return personal
    ? t('Reconnect this account in provider settings.')
    : t('This account is unavailable. Ask your team admin to restore access.')
}

/** The account a pending Bot is bound to cannot run: why, and the way back to it. */
export function ChiefAccountUnavailable({
  teamId,
  target,
  connectionId,
  retry,
  reconnecting,
  setReconnecting,
}: {
  teamId: string
  /** The bound computer, while the team still lists it. */
  target?: RuntimeInstance
  connectionId?: string
  retry: () => void
  reconnecting: boolean
  setReconnecting: (reconnecting: boolean) => void
}) {
  if (target?.local?.box && !target.local.online)
    return <PendingComputer teamId={teamId} deviceId={target.local.deviceId} retry={retry} />
  const canSignIn = target && !connectionId && target.chat?.blocked === 'sign_in_required'

  return (
    <div className="mb-3 flex w-full max-w-[440px] flex-wrap items-center gap-3 rounded-xl bg-surface-sunken p-3 text-left text-sm text-secondary">
      {canSignIn && reconnecting && (
        <RuntimeLoginDialog
          teamId={teamId}
          instance={target}
          onClose={() => setReconnecting(false)}
        />
      )}
      <span>{unavailableReason(target, connectionId)}</span>
      {canSignIn ? (
        <Button size="sm" onClick={() => setReconnecting(true)}>
          {t('Reconnect')}
        </Button>
      ) : (
        <Button size="sm" onClick={retry}>
          {t('Retry')}
        </Button>
      )}
    </div>
  )
}
