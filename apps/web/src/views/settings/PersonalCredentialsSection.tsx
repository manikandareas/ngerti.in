import { useCallback, useEffect, useState } from 'react'

import { api } from '../../api'
import { CloudLogo } from '../../components/CloudLogo'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { SkeletonReveal } from '../../components/SkeletonReveal'
import { Button } from '../../components/ui/button'
import { INLINE_LINK } from '../../components/ui/inline-link'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { isGoogle } from '../../types'

import { needsTeamGoogleClient } from './personalConnectorOpens'
import {
  PERSONAL_CREDENTIALS_CHANGED,
  connectPersonalCredential,
  credentialFor,
  nameOf,
} from './personalCredentials'
import { TEAM_SETTINGS_DEFAULT_SECTION } from './settingsNav'
import { SettingsCard, SettingsRow } from './shared'
import { useAdminName } from './useAdminName'

import type {
  AtlasTeam,
  PersonalCredential,
  PersonalCredentialProvider,
  TeamGoogleClient,
} from '../../types'

const PROVIDERS: { provider: PersonalCredentialProvider; name: string; description: string }[] = [
  {
    provider: 'github',
    name: 'GitHub',
    description: t(
      'Act as yourself on GitHub — commits, PRs and comments are authored by you instead of ngertiin[bot]. Tasks scoped to one repository keep using ngertiin[bot].',
    ),
  },
  {
    provider: 'linear',
    name: 'Linear',
    description: t(
      'Linear issues and comments are authored by you instead of the team’s Linear app.',
    ),
  },
  {
    provider: 'gmail',
    name: 'Gmail',
    description: t('Let your Bots and tasks read, label, draft and send mail in your own inbox.'),
  },
  {
    provider: 'google-drive',
    name: 'Google Drive',
    description: t('Let your Bots and tasks find, read and save files in your own Google Drive.'),
  },
  {
    provider: 'google-calendar',
    name: 'Google Calendar',
    description: t(
      'Let your Bots and tasks check your schedule and create or update events in your own Google Calendar.',
    ),
  },
]
// The login is styled, so split one sentence around it.
const CONNECTED_AS = t('Connected as {login}').split('{login}')

export function PersonalCredentialsSection({
  team,
  onOpenSection,
}: {
  team: AtlasTeam | undefined
  /** Switch Settings to another section, e.g. Team settings for the Google OAuth client. */
  onOpenSection?: (section: string, row?: string) => void
}) {
  const [credentials, setCredentials] = useState<PersonalCredential[] | null>(null)
  // Gmail / Google Drive go through the current team's own OAuth client, else Ngertiin's Composio.
  // Null while unknown, or when it could not be read: Connect stays available and says why if it fails.
  const [googleClient, setGoogleClient] = useState<TeamGoogleClient | null>(null)
  const admin = useAdminName(team?.id, Boolean(team && team.role !== 'ADMINISTRATOR'))
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState<PersonalCredentialProvider | null>(null)
  const [disconnecting, setDisconnecting] = useState<PersonalCredentialProvider | null>(null)

  const refresh = useCallback(() => {
    void api
      .atlasListPersonalCredentials()
      .then((list) => {
        setCredentials(list)
        setLoadFailed(false)
      })
      .catch((err: unknown) => {
        setLoadFailed(true)
        toast.apiError(t('Could not load Personal Credentials'), err)
      })
    if (team) {
      void api
        .atlasGetTeamGoogleClient(team.id)
        .then(setGoogleClient)
        .catch(() => setGoogleClient(null))
    }
  }, [team])

  // Refetch after a claimed deep link, and on focus as a fallback.
  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener(PERSONAL_CREDENTIALS_CHANGED, refresh)

    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener(PERSONAL_CREDENTIALS_CHANGED, refresh)
    }
  }, [refresh])

  async function connect(provider: PersonalCredentialProvider) {
    setBusy(provider)
    try {
      await connectPersonalCredential(provider, team?.id)
    } finally {
      setBusy(null)
    }
  }

  async function disconnect(provider: PersonalCredentialProvider) {
    setBusy(provider)
    try {
      await api.atlasDeletePersonalCredential(provider, isGoogle(provider) ? team?.id : undefined)
      toast.success(t('{name} disconnected', { name: nameOf(provider) }))
    } catch (err) {
      toast.apiError(t('Could not disconnect {name}', { name: nameOf(provider) }), err)
    } finally {
      setBusy(null)
      refresh()
    }
  }

  return (
    <div>
      <p className="mb-5 text-[13px] leading-relaxed text-secondary">
        {t(
          'Connect your own accounts so your Bots and tasks act as you. Used when you send a message, and for automated runs in Bots and tasks you own.',
        )}
      </p>
      {!credentials && loadFailed && (
        <SettingsCard>
          <SettingsRow label={t('Couldn’t load your Personal Credentials.')}>
            <Button type="button" size="sm" variant="secondary" onClick={refresh}>
              {t('Retry')}
            </Button>
          </SettingsRow>
        </SettingsCard>
      )}
      {(credentials || !loadFailed) && (
        <SkeletonReveal
          ready={Boolean(credentials)}
          skeleton={<div aria-busy="true" className="h-[340px] rounded-[10px] bg-state-selected" />}
        >
          <SettingsCard>
            {PROVIDERS.map(({ provider, name, description }) => {
              const credential = credentialFor(credentials, provider, team?.id)
              const needsTeamClient = needsTeamGoogleClient(provider, googleClient)
              const viaComposio =
                isGoogle(provider) && googleClient?.clientId === null && googleClient.composio

              return (
                <div key={provider} className="flex items-center gap-4 px-4 py-3.5">
                  <div className="flex size-7 shrink-0 items-center justify-center rounded-md bg-surface-sunken">
                    <CloudLogo provider={provider} size={16} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-main">{name}</div>
                    <p className="mt-0.5 text-[12px] leading-[1.45] text-tertiary">{description}</p>
                    {!credential && viaComposio && (
                      <p className="mt-1.5 text-[12px] text-secondary">
                        {t('Connects through Composio, which handles this data for Ngertiin.')}
                      </p>
                    )}
                    {!credential && needsTeamClient && (
                      <p className="mt-1.5 text-[12px] text-secondary">
                        {admin
                          ? t(
                              'Needs a Google OAuth client. Ask {name} to add one in Workspace › General.',
                              {
                                name: admin,
                              },
                            )
                          : t(
                              'Needs a Google OAuth client in Workspace › General.',
                            )}{' '}
                        {/* Only admins can add the client; everyone else is told whom to ask. */}
                        {team?.role === 'ADMINISTRATOR' && onOpenSection && (
                          <>
                            {' · '}
                            <button
                              type="button"
                              className={INLINE_LINK}
                              onClick={() =>
                                onOpenSection(
                                  TEAM_SETTINGS_DEFAULT_SECTION,
                                  t('Google OAuth client'),
                                )
                              }
                            >
                              {t('Open General')}
                            </button>
                          </>
                        )}
                      </p>
                    )}
                    <div className="t-collapse" data-open={Boolean(credential)}>
                      <div className="t-collapse-inner">
                        {credential && (
                          <p className="mt-1.5 text-[12px] text-secondary">
                            {CONNECTED_AS[0]}
                            <span className="font-medium text-main">{credential.login}</span>
                            {CONNECTED_AS[1]}
                            {credential.workspaceName && ` · ${credential.workspaceName}`}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                  {credential ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy === provider}
                      onClick={() => setDisconnecting(provider)}
                    >
                      {t('Disconnect')}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      disabled={busy === provider || needsTeamClient}
                      onClick={() => void connect(provider)}
                    >
                      {t('Connect')}
                    </Button>
                  )}
                </div>
              )
            })}
          </SettingsCard>
        </SkeletonReveal>
      )}
      <ConfirmDialog
        open={disconnecting !== null}
        title={t('Disconnect {name}', { name: disconnecting ? nameOf(disconnecting) : '' })}
        description={
          disconnecting === 'github' || disconnecting === 'linear'
            ? t(
                'Your messages will use the team’s credentials again. The grant is also revoked at the provider.',
              )
            : t(
                'Your Bots and tasks will no longer have access. Google revokes the grant once neither Gmail nor Google Drive is connected.',
              )
        }
        confirmLabel={t('Disconnect')}
        destructive
        onConfirm={() => (disconnecting ? disconnect(disconnecting) : undefined)}
        onClose={() => setDisconnecting(null)}
      />
    </div>
  )
}
