import { useEffect, useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { INLINE_LINK } from '../../components/ui/inline-link'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { isGoogle } from '../../types'
import { needsTeamGoogleClient } from '../settings/personalConnectorOpens'
import { connectPersonalCredential, nameOf } from '../settings/personalCredentials'
import { useAdminName } from '../settings/useAdminName'

import type {
  AtlasTeam,
  PersonalCredential,
  PersonalCredentialProvider,
  TeamGoogleClient,
} from '../../types'

const capabilities: Record<PersonalCredentialProvider, string> = {
  github: t(
    'Commits, pull requests and comments use your identity. Tasks scoped to one repository keep the GitHub App identity.',
  ),
  linear: t('Your name appears on issues and comments you create.'),
  gmail: t('Let your Bots and tasks read, label, draft and send mail in your own inbox.'),
  'google-drive': t('Let your Bots and tasks find, read and save files in your own Google Drive.'),
  'google-calendar': t(
    'Let your Bots and tasks check your schedule and create or update events in your own Google Calendar.',
  ),
}

export function PersonalConnection({
  team,
  provider,
  credential,
  onChanged,
  onSettings,
}: {
  team: AtlasTeam
  provider: PersonalCredentialProvider
  credential?: PersonalCredential
  onChanged: () => void
  onSettings: (section: string) => void
}) {
  const google = isGoogle(provider)
  const [client, setClient] = useState<TeamGoogleClient | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const admin = useAdminName(team.id, google && team.role !== 'ADMINISTRATOR')

  useEffect(() => {
    if (!google) return
    let active = true

    void api
      .atlasGetTeamGoogleClient(team.id)
      .then((result) => {
        if (active) {
          setClient(result)
          setFailed(false)
        }
      })
      .catch(() => {
        if (active) setFailed(true)
      })

    return () => {
      active = false
    }
  }, [team.id, google, attempt])
  const needsClient = needsTeamGoogleClient(provider, client)
  const nextMethod = google && client?.clientId === null && client.composio ? 'composio' : 'oauth'
  const method = credential?.method ?? nextMethod
  const canReconnect = !credential || method === nextMethod
  const name = nameOf(provider)
  const change = async (disconnect: boolean) => {
    setBusy(true)
    try {
      if (disconnect) {
        await api.atlasDeletePersonalCredential(provider, google ? team.id : undefined)
        toast.success(t('{name} disconnected', { name }))
      } else await connectPersonalCredential(provider, team.id)
      onChanged()
    } catch (err) {
      toast.apiError(t('Could not disconnect {name}', { name }), err)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="space-y-2 border-b border-line-control/60 py-5">
      <h3 className="text-[13px] font-medium text-main">{t('Personal account')}</h3>
      <p className="text-[12.5px] leading-relaxed text-secondary">{capabilities[provider]}</p>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-48 break-words text-[13px] text-main">
          {credential ? t('Connected as {login}', { login: credential.login }) : t('Not connected')}
          <div className="mt-1 text-xs text-secondary">
            {provider === 'linear' && credential?.workspaceName && `${credential.workspaceName} · `}
            {google ? team.name : t('Across your workspaces')}
            {(!google || client || credential?.method) &&
              ` · ${method === 'composio' ? 'Composio' : 'OAuth'}`}
          </div>
        </div>
        {credential && (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm(true)}>
            {t('Disconnect')}
          </Button>
        )}
        {canReconnect && !needsClient && (
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || (google && !client)}
            onClick={() => void change(false)}
          >
            {credential ? t('Reconnect') : t('Connect')}
          </Button>
        )}
      </div>
      {failed && (
        <button className={INLINE_LINK} onClick={() => setAttempt((v) => v + 1)}>
          {t('Could not load Google settings. Retry')}
        </button>
      )}
      {!credential && nextMethod === 'composio' && (
        <p className="text-xs text-secondary">
          {t('Connects through Composio, which handles this data for Ngertiin.')}
        </p>
      )}
      {needsClient && (
        <p className="text-xs text-secondary">
          {admin
            ? t('Needs a Google OAuth client. Ask {name} to add one in Workspace › General.', {
                name: admin,
              })
            : t('Needs a Google OAuth client in Workspace › General.')}{' '}
          {team.role === 'ADMINISTRATOR' && (
            <button className={INLINE_LINK} onClick={() => onSettings('workspace.general')}>
              {t('Open General')}
            </button>
          )}
        </p>
      )}
      {credential && client && !canReconnect && !needsClient && (
        <p className="text-xs text-secondary">
          {t(
            'The connection method has changed. Disconnect this account before choosing another method.',
          )}
        </p>
      )}
      <ConfirmDialog
        open={confirm}
        destructive
        title={t('Disconnect {name}', { name })}
        description={
          google
            ? t('Bots and tasks using this personal account in this workspace will lose access.')
            : t(
                'Your messages will use the team’s credentials again. The grant is also revoked at the provider.',
              )
        }
        confirmLabel={t('Disconnect')}
        onConfirm={() => change(true)}
        onClose={() => setConfirm(false)}
      />
    </section>
  )
}
