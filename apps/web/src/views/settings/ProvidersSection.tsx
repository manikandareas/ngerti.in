import { useQuery, useQueryClient } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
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
import { LoadFailed } from './shared'
import { NoTeam, SettingsPageFrame } from './TeamPageSections'

import type { AtlasTeam } from '../../types'
import type { ProviderConnection } from '../../types/provider-connections'

/** The organization's API keys. Subscriptions are signed in on each computer instead. */
export function ProvidersSection({ team }: { team: AtlasTeam | undefined }) {
  const [filter, setFilter] = useState('')
  const [adding, setAdding] = useState(false)

  if (!team) return <NoTeam />

  return (
    <SettingsPageFrame
      title={t('AI Providers')}
      filter={filter}
      onFilterChange={setFilter}
      searchLabel={t('Search AI providers')}
      searchPlaceholder={t('Providers')}
    >
      <ProvidersSectionBody
        teamId={team.id}
        isAdmin={team.role === 'ADMINISTRATOR'}
        filter={filter}
        adding={adding}
        onAdding={setAdding}
      />
    </SettingsPageFrame>
  )
}

function nextToggleStatus(connection: ProviderConnection): 'ready' | 'sign_in_required' | 'disabled' {
  if (connection.status !== 'disabled') return 'disabled'

  return connection.hasSecret ? 'ready' : 'sign_in_required'
}

function ProvidersSectionBody({
  teamId,
  isAdmin,
  filter,
  adding,
  onAdding,
}: {
  teamId: string
  isAdmin: boolean
  filter: string
  adding: boolean
  onAdding: (adding: boolean) => void
}) {
  const client = useQueryClient()
  const [sharing, setSharing] = useState<ProviderConnection | null>(null)
  const [editing, setEditing] = useState<ProviderConnection | null>(null)
  const [revoking, setRevoking] = useState<ProviderConnection | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const queryKey = ['provider-connections', teamId] as const
  const query = useQuery({
    queryKey,
    queryFn: () => api.atlasListProviderConnections(teamId),
  })
  useToolbarPrimaryAction(isAdmin ? t('Add API key') : null, () => onAdding(true))

  const reload = () => void client.invalidateQueries({ queryKey })

  const needle = filter.trim().toLowerCase()
  // Subscription connections are retired: members sign in on their own computer.
  const orgProviders = (query.data ?? []).filter((connection) => {
    if (connection.scope !== 'org' || connection.billingMode !== 'api_key') return false
    if (!needle) return true
    const haystack =
      `${connection.label} ${providerBadgeLabel(connection)} ${connection.provider}`.toLowerCase()

    return haystack.includes(needle)
  })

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
          <ProviderGroup
            title={t('API keys')}
            description={t('Administrators choose who can use each key.')}
            empty={
              isAdmin
                ? t('No API keys yet. Members sign agents in on their own computers.')
                : t('No API keys have been shared with you.')
            }
            icon={<KeyRound className="h-4 w-4 text-tertiary" />}
            action={
              isAdmin ? (
                <Button size="sm" variant="secondary" onClick={() => onAdding(true)}>
                  {t('Add API key')}
                </Button>
              ) : undefined
            }
            providers={orgProviders}
            busyId={busyId}
            onShare={setSharing}
            onEdit={setEditing}
            onToggleDisabled={(conn) => void toggleDisabled(conn)}
            onRevoke={setRevoking}
          />
        )}
      </div>

      {adding && (
        <AddProviderDialog
          teamId={teamId}
          onClose={() => onAdding(false)}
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
