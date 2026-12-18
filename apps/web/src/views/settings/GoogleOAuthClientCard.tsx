import { useEffect, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { openMarketplace } from '../cloud/marketplace'

import { LoadFailed, SettingsEmptyRow, SettingsGroup, SettingsRow } from './shared'
import { rowInputClasses } from './styles'
import { useAdminName } from './useAdminName'

import type { AtlasTeam } from '../../types'

// The team's own Google OAuth client, which members' Gmail and Google Drive
// Personal Credentials connect through. The secret is write-only. Where the
// deployment offers Composio (a hosted service), members can connect without one,
// so the client is optional until the team saves it.
export function GoogleOAuthClientCard({ team }: { team: AtlasTeam }) {
  const isAdmin = team.role === 'ADMINISTRATOR'
  const [savedClientId, setSavedClientId] = useState<string | null | undefined>(undefined)
  const [composio, setComposio] = useState(false)
  const [clientId, setClientId] = useState('')
  const [clientSecret, setClientSecret] = useState('')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const admin = useAdminName(team.id, !isAdmin)

  useEffect(() => {
    void api
      .atlasGetTeamGoogleClient(team.id)
      .then(({ clientId: id, composio: viaComposio }) => {
        setSavedClientId(id)
        setComposio(viaComposio)
        setClientId(id ?? '')
        setFailed(false)
      })
      // Not "not configured": an admin would otherwise overwrite a client they cannot see.
      .catch(() => setFailed(true))
  }, [team.id, attempt])

  async function save() {
    setSaving(true)
    try {
      await api.atlasSetTeamGoogleClient(team.id, clientId.trim(), clientSecret)
      setSavedClientId(clientId.trim())
      setClientSecret('')
      toast.success(t('Google OAuth client saved'))
    } catch (err) {
      toast.apiError(t('Could not save the Google OAuth client'), err)
    } finally {
      setSaving(false)
    }
  }

  async function remove() {
    setSaving(true)
    try {
      await api.atlasDeleteTeamGoogleClient(team.id)
      setSavedClientId(null)
      setClientId('')
      toast.success(t('Google OAuth client removed'))
    } catch (err) {
      toast.apiError(t('Could not remove the Google OAuth client'), err)
    } finally {
      setSaving(false)
    }
  }

  const optional = composio && savedClientId === null

  return (
    <SettingsGroup
      title={
        <>
          {t('Google OAuth client')}
          {optional && isAdmin && (
            <span className="ml-2 text-[12px] font-normal text-tertiary">{t('Optional')}</span>
          )}
        </>
      }
      description={
        optional
          ? t(
              'Members can connect Gmail, Google Drive and Google Calendar in Marketplace through Composio. Add your own Google Cloud OAuth client to connect through it instead.',
            )
          : t(
              'Members connect Gmail, Google Drive and Google Calendar through your own Google Cloud OAuth client.',
            )
      }
      bare={failed}
    >
      <button
        type="button"
        className="mb-3 text-[13px] text-primary hover:underline"
        onClick={() => openMarketplace('gmail', team.id)}
      >
        {t('Open Marketplace')}
      </button>
      {failed ? (
        <div>
          <LoadFailed
            message={t('Couldn’t load the Google OAuth client.')}
            onRetry={() => setAttempt((value) => value + 1)}
          />
        </div>
      ) : isAdmin ? (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void save()
          }}
        >
          <SettingsRow label={t('Client ID')} htmlFor="google-client-id">
            <input
              id="google-client-id"
              type="text"
              required
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="…apps.googleusercontent.com"
              className={rowInputClasses}
            />
          </SettingsRow>
          <div className="border-t border-line-control/50">
            <SettingsRow
              label={t('Client secret')}
              description={savedClientId ? t('Saved. Enter a new one to replace it.') : undefined}
              htmlFor="google-client-secret"
            >
              <input
                id="google-client-secret"
                type="password"
                required
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                autoComplete="off"
                className={rowInputClasses}
              />
            </SettingsRow>
          </div>
          <div className="flex justify-end gap-2 border-t border-line-control/50 px-4 py-3">
            {savedClientId && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={saving}
                onClick={() => void remove()}
              >
                {t('Remove')}
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              type="submit"
              disabled={saving || !clientId.trim() || !clientSecret}
            >
              {saving ? t('Saving…') : t('Save')}
            </Button>
          </div>
        </form>
      ) : (
        <SettingsEmptyRow>
          {savedClientId === undefined
            ? '—'
            : savedClientId
              ? t('Configured. Connect Gmail, Google Drive or Google Calendar in Marketplace.')
              : composio
                ? t('Not required. Connect Gmail, Google Drive or Google Calendar in Marketplace.')
                : admin
                  ? t('Not configured. Ask {name} to add one.', { name: admin })
                  : t('Not configured. Ask a workspace administrator to add one.')}
        </SettingsEmptyRow>
      )}
    </SettingsGroup>
  )
}
