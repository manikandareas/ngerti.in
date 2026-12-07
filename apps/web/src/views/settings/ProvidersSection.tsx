import { useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound, Users } from 'lucide-react'
import { useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useToolbarPrimaryAction } from '../../hooks/useToolbarPrimaryAction'
import { t } from '../../i18n'
import { providerBadgeLabel } from '../../lib/providerPresentation'

import { AddProviderDialog } from './AddProviderDialog'
import { EditProviderDialog, ProviderShareDialog } from './ProviderDialogs'
import { ProviderGroup } from './ProviderGroupList'
import { ProviderSignInDialog } from './ProviderSignInDialog'
import { LoadFailed } from './shared'
import { NoTeam, SettingsPageFrame } from './TeamPageSections'

import type { AtlasTeam } from '../../types'
import type { ProviderConnection, ProviderConnectionScope } from '../../types/provider-connections'

export function ProvidersSection({ team }: { team: AtlasTeam | undefined }) {
  const [filter, setFilter] = useState('')
  const [addingScope, setAddingScope] = useState<ProviderConnectionScope | null>(null)

  if (!team) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('AI Providers')}
      subtitle={t(
        'Manage shared team AI providers and your own personal connections independently of computers.',
      )}
      filter={filter}
      onFilterChange={setFilter}
      searchLabel={t('Search AI providers')}
      searchPlaceholder={t('Providers')}
    >
      <ProvidersSectionBody
        teamId={team.id}
        isAdmin={team.role === 'ADMINISTRATOR'}
        filter={filter}
        addingScope={addingScope}
        onOpenAdd={setAddingScope}
      />
    </SettingsPageFrame>
  )
}

function nextToggleStatus(connection: ProviderConnection): 'ready' | 'sign_in_required' | 'disabled' {
  if (connection.status !== 'disabled') return 'disabled'

  return connection.billingMode === 'api_key' && connection.hasSecret
    ? 'ready'
    : 'sign_in_required'
}

function ProvidersSectionBody({
  teamId,
  isAdmin,
  filter,
  addingScope,
  onOpenAdd,
}: {
  teamId: string
  isAdmin: boolean
  filter: string
  addingScope: ProviderConnectionScope | null
  onOpenAdd: (scope: ProviderConnectionScope | null) => void
}) {
  const client = useQueryClient()
  const [sharing, setSharing] = useState<ProviderConnection | null>(null)
  const [signingIn, setSigningIn] = useState<ProviderConnection | null>(null)
  const [editing, setEditing] = useState<ProviderConnection | null>(null)
  const [revoking, setRevoking] = useState<ProviderConnection | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const queryKey = ['provider-connections', teamId] as const
  const query = useQuery({
    queryKey,
    queryFn: () => api.atlasListProviderConnections(teamId),
  })

  useToolbarPrimaryAction(t('Add provider'), () => onOpenAdd(isAdmin ? 'org' : 'personal'))

  const reload = () => void client.invalidateQueries({ queryKey })
  const needle = filter.trim().toLowerCase()
  const filtered = (query.data ?? []).filter((connection) => {
    if (!needle) return true
    const haystack =
      `${connection.label} ${providerBadgeLabel(connection)} ${connection.provider}`.toLowerCase()

    return haystack.includes(needle)
  })
  const orgProviders = filtered.filter((connection) => connection.scope === 'org')
  const personalProviders = filtered.filter((connection) => connection.scope === 'personal')

  async function toggleDisabled(connection: ProviderConnection) {
    setBusyId(connection.connectionId)
    try {
      const nextStatus = nextToggleStatus(connection)

      await api.atlasUpdateProviderConnection(teamId, connection.connectionId, {
        status: nextStatus,
      })
      toast.success(nextStatus === 'disabled' ? t('Provider disabled') : t('Provider re-enabled'))
      reload()
    } catch (error) {
      toast.apiError(t('Could not update provider'), error)
    } finally {
      setBusyId(null)
    }
  }

  async function confirmRevoke() {
    if (!revoking) return
    setBusyId(revoking.connectionId)
    try {
      await api.atlasDeleteProviderConnection(teamId, revoking.connectionId)
      toast.success(t('Provider connection revoked'))
      setRevoking(null)
      reload()
    } catch (error) {
      toast.apiError(t('Could not revoke provider'), error)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-6 lg:p-8">
      <div className="mx-auto w-full max-w-4xl space-y-8">
        {query.isError && (
          <LoadFailed
            message={t('Could not load AI providers.')}
            onRetry={() => void query.refetch()}
          />
        )}

        {query.isLoading ? (
          <div aria-busy="true" className="space-y-3">
            <div className="h-20 animate-pulse rounded-xl bg-state-selected" />
            <div className="h-20 animate-pulse rounded-xl bg-state-selected" />
          </div>
        ) : (
          <>
            <ProviderGroup
              title={t('Team / Org Providers')}
              description={t(
                'Shared team subscriptions and API keys. Administrators choose who can use each connection.',
              )}
              empty={
                isAdmin
                  ? t('No team providers configured yet. Add one to share with your team.')
                  : t('No team providers have been shared with you yet.')
              }
              icon={<Users className="h-4 w-4 text-tertiary" />}
              action={
                isAdmin ? (
                  <Button size="sm" variant="secondary" onClick={() => onOpenAdd('org')}>
                    {t('Add team provider')}
                  </Button>
                ) : undefined
              }
              providers={orgProviders}
              busyId={busyId}
              onSignIn={setSigningIn}
              onShare={setSharing}
              onEdit={setEditing}
              onToggleDisabled={(conn) => void toggleDisabled(conn)}
              onRevoke={setRevoking}
            />

            <ProviderGroup
              title={t('My Personal Providers')}
              description={t(
                'Private to your account. Even team administrators cannot view or use your personal connections.',
              )}
              empty={t('No personal providers yet. Add your own subscription or API key anytime.')}
              icon={<KeyRound className="h-4 w-4 text-tertiary" />}
              action={
                <Button size="sm" variant="secondary" onClick={() => onOpenAdd('personal')}>
                  {t('Add personal provider')}
                </Button>
              }
              providers={personalProviders}
              busyId={busyId}
              onSignIn={setSigningIn}
              onEdit={setEditing}
              onToggleDisabled={(conn) => void toggleDisabled(conn)}
              onRevoke={setRevoking}
            />
          </>
        )}
      </div>

      {addingScope && (
        <AddProviderDialog
          teamId={teamId}
          initialScope={addingScope}
          isAdmin={isAdmin}
          onClose={() => onOpenAdd(null)}
          onSaved={reload}
        />
      )}

      {sharing && (
        <ProviderShareDialog
          teamId={teamId}
          connection={sharing}
          onClose={() => setSharing(null)}
          onSaved={reload}
        />
      )}

      {signingIn && (
        <ProviderSignInDialog
          teamId={teamId}
          connection={signingIn}
          onClose={() => setSigningIn(null)}
          onSignedIn={reload}
        />
      )}

      {editing && (
        <EditProviderDialog
          teamId={teamId}
          connection={editing}
          onClose={() => setEditing(null)}
          onSaved={reload}
        />
      )}

      {revoking && (
        <ConfirmDialog
          open
          title={t('Revoke {name}?', { name: revoking.label })}
          description={t(
            'New turns and routines using this provider will stop immediately. Existing conversation transcripts are preserved.',
          )}
          confirmLabel={t('Revoke')}
          onConfirm={() => void confirmRevoke()}
          onClose={() => setRevoking(null)}
        />
      )}
    </div>
  )
}
