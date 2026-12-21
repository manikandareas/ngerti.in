import { Globe, ShieldCheck, KeyRound, Clock, Monitor, Loader2 } from 'lucide-react'
import { useState } from 'react'

import { AgentMessageRow } from '../../components/agent/AgentMessageRow'
import { AgentQuote } from '../../components/agent/panel/ConnectCardRows'
import { DecisionTitle } from '../../components/agent/panel/DecisionTitle'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { RadioGroup, RadioGroupItem } from '../../components/ui/radio-group'
import { t } from '../../i18n'

import { usePrivateAccess } from './access'
import { CredentialEditor } from './CredentialEditor'

import type { WebsiteAccess } from './access'
import type { AgentProvider } from '../../types/runtime'
import type { ReactNode } from 'react'

export function WebsiteChatCards({
  teamId,
  sessionId,
  provider,
}: {
  teamId: string
  sessionId: string
  provider?: AgentProvider
}) {
  const rows = usePrivateAccess(teamId)?.requests.filter((row) => row.sessionId === sessionId)

  if (!rows?.length) return null

  return (
    <div className="mt-3 space-y-3 px-3">
      {rows.map((row) => (
        <AgentMessageRow key={row.id} agent={{ sessionId, provider }} task>
          <WebsiteCard row={row} />
        </AgentMessageRow>
      ))}
    </div>
  )
}

export function WebsiteCard({
  row,
  source,
  view = 'chat',
}: {
  row: WebsiteAccess
  source?: ReactNode
  view?: 'home' | 'chat' | 'inbox'
}) {
  const scope = usePrivateAccess()
  const [selection, choose] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [manual, setManual] = useState(false)
  const [error, setError] = useState(false)
  const key = (account: WebsiteAccess['accounts'][number]) =>
    `${account.id}:${String(account.revision)}`
  const account =
    row.accounts.length === 1
      ? row.accounts[0]
      : row.accounts.find((entry) => key(entry) === selection)
  const pending = row.status === 'pending'
  const local = scope?.device.state === 'ready' && scope.device.deviceId === row.deviceId

  async function act(action: 'approve' | 'deny' | 'cancel' | 'manual') {
    if (!scope || busy || (action === 'approve' && !account)) return
    setBusy(true)
    setError(false)
    try {
      if (action === 'approve') {
        if (account) await scope.answer(row, { action, account })
      } else await scope.answer(row, { action })
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section
      aria-label={t('Website sign-in')}
      className={
        view === 'inbox'
          ? 'chat-ask-page mx-auto flex w-full max-w-[640px] flex-col gap-1.5 px-6 pb-10 pt-12 text-[13px] text-main'
          : `chat-ask decision-folder gap-1.5 text-[13px] text-main ${view === 'home' ? 'decision-home' : ''}`
      }
    >
      {source}
      <DecisionTitle as={view === 'inbox' ? 'h1' : 'h3'}>
        {t('{bot} wants to retrieve an attendance report', { bot: row.bot || t('Bot') })}
      </DecisionTitle>
      {(row.routine || row.work !== row.bot) && (
        <div className="text-xs text-tertiary">
          {row.routine ? t('Routine') : t('Task')} · <bdi>{row.work}</bdi>
        </div>
      )}
      <AgentQuote text={row.purpose} />
      <div className="my-2 space-y-2 rounded-[10px] border border-line-control/80 px-3 py-3">
        <div className="flex items-start gap-2.5">
          <Globe className="mt-0.5 size-4 shrink-0 text-secondary" />
          <div className="min-w-0">
            <bdi dir="ltr" className="block break-all font-medium">
              {row.origin}
            </bdi>
            <p className="mt-0.5 text-xs text-secondary">{row.device}</p>
          </div>
        </div>
        {pending && (
          <div className="border-t border-line-control/60 pt-2">
            {row.accounts.length > 1 ? (
              <div>
                <p className="mb-1.5 text-xs text-secondary">{t('Choose an account')}</p>
                <RadioGroup<string>
                  aria-label={t('Choose an account')}
                  value={account ? key(account) : ''}
                  onValueChange={choose}
                  disabled={busy}
                  className="max-h-44 space-y-1 overflow-y-auto p-0.5"
                >
                  {row.accounts.map((entry) => (
                    <RadioGroupItem
                      key={key(entry)}
                      value={key(entry)}
                      className="group flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 text-left outline-none hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-focus data-[checked]:bg-state-selected data-[disabled]:opacity-60"
                    >
                      <span
                        aria-hidden
                        className="size-3.5 shrink-0 rounded-full border border-line-active group-data-[checked]:border-[4px] group-data-[checked]:border-current"
                      />
                      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 [overflow-wrap:anywhere]">
                        <bdi className="font-medium">{entry.name}</bdi>{' '}
                        <bdi className="text-secondary">{entry.maskedUsername}</bdi>
                      </span>
                    </RadioGroupItem>
                  ))}
                </RadioGroup>
              </div>
            ) : (
              <div className="flex items-center gap-2.5 text-secondary">
                <KeyRound className="size-4 shrink-0" />
                {account ? (
                  <span>
                    <bdi className="font-medium text-main">{account.name}</bdi> ·{' '}
                    <bdi>{account.maskedUsername}</bdi>
                  </span>
                ) : (
                  t('No matching login on this device.')
                )}
              </div>
            )}
          </div>
        )}
      </div>
      {pending ? (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-secondary">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="size-3.5 shrink-0" />
            {t('One login attempt only')}
          </span>
          <time
            dateTime={row.expiresAt}
            title={new Date(row.expiresAt).toLocaleString()}
            className="inline-flex items-center gap-1.5"
          >
            <Clock className="size-3.5" />
            {t('Expires {time}', {
              time: new Date(row.expiresAt).toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              }),
            })}
          </time>
        </div>
      ) : (
        <p role="status" className="flex items-center gap-2 text-secondary">
          <Loader2 className="size-3.5 shrink-0 motion-safe:animate-spin" />
          {row.stopping
            ? t('Stop requested. Waiting for the sign-in result.')
            : row.status === 'approved'
              ? t('Approved once. Waiting for the trusted Mac…')
              : t('Signing in privately…')}
        </p>
      )}
      {!row.available && pending && (
        <p className="mt-2 text-xs text-secondary">
          {t('Open Ngertiin on the trusted Mac to continue.')}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-2 text-error">
          {t('This request changed or could not be confirmed. Check its current status.')}
        </p>
      )}
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {pending && !row.accounts.length && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setManual(true)}>
            {t('Sign in manually')}
          </Button>
        )}
        {!row.stopping && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void act(pending && row.accounts.length ? 'deny' : 'cancel')}
          >
            {pending && row.accounts.length ? t('Deny') : pending ? t('Cancel') : t('Stop')}
          </Button>
        )}
        {pending &&
          (row.accounts.length ? (
            <Button
              size="sm"
              disabled={busy || !account || !row.available}
              onClick={() => void act('approve')}
            >
              {t('Allow once')}
            </Button>
          ) : (
            <Button size="sm" disabled={!local || busy} onClick={() => setEditing(true)}>
              {t('Add credential')}
            </Button>
          ))}
      </div>
      {editing && <CredentialEditor loginUrl={row.loginUrl} onClose={() => setEditing(false)} />}
      <ConfirmDialog
        open={manual}
        icon={<Monitor className="size-4" />}
        title={t('Sign in manually')}
        onClose={() => setManual(false)}
        description={
          <>
            {t(
              'Open this address privately on a device that Bots cannot observe. This closes the request without approving a login or sharing your session.',
            )}
            <bdi
              dir="ltr"
              className="mt-3 block break-all rounded-lg bg-surface-sunken px-3 py-2 text-left font-medium text-main"
            >
              {row.loginUrl}
            </bdi>
          </>
        }
        confirmLabel={t('Close request')}
        onConfirm={() => act('manual')}
      />
    </section>
  )
}
