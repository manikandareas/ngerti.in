import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { api } from '../../api'
import { ConfirmDialog } from '../../components/ConfirmDialog'
import { SearchBox } from '../../components/Toolbar'
import { toast } from '../../components/ui/toast'
import { RUNTIME_INSTANCES_CHANGED } from '../../hooks/useRuntimeInstances'
import { useToolbarPrimaryAction } from '../../hooks/useToolbarPrimaryAction'
import { t } from '../../i18n'
import { needsProviderSetup, providerBadgeLabel } from '../../lib/providerPresentation'

import { AddProviderDialog } from './AddProviderDialog'
import { EditProviderDialog, ProviderShareDialog } from './ProviderDialogs'
import { ProviderGroup } from './ProviderGroupList'
import { LoadFailed } from './shared'
import { NoTeam, SettingsPageFrame } from './TeamPageSections'
import { UsageSwitch } from './UsageControls'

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
      inset={false}
      searchable={false}
      filter={filter}
      onFilterChange={setFilter}
    >
      {(header) => (
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-12 lg:px-8">
          <div className="@container mx-auto w-full max-w-5xl">
            {header}
            <ProvidersSectionBody
              teamId={team.id}
              isAdmin={team.role === 'ADMINISTRATOR'}
              filter={filter}
              onFilterChange={setFilter}
              adding={adding}
              onAdding={setAdding}
            />
          </div>
        </div>
      )}
    </SettingsPageFrame>
  )
}

function nextToggleStatus(
  connection: ProviderConnection,
): 'ready' | 'sign_in_required' | 'disabled' {
  if (connection.status !== 'disabled') return 'disabled'

  return connection.hasSecret ? 'ready' : 'sign_in_required'
}

function ProvidersSectionBody({
  teamId,
  isAdmin,
  filter,
  onFilterChange,
  adding,
  onAdding,
}: {
  teamId: string
  isAdmin: boolean
  filter: string
  onFilterChange: (value: string) => void
  adding: boolean
  onAdding: (adding: boolean) => void
}) {
  const [status, setStatus] = useState<'all' | 'ready' | 'other'>('all')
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

  const reload = () => {
    void client.invalidateQueries({ queryKey })
    window.dispatchEvent(new Event(RUNTIME_INSTANCES_CHANGED))
  }

  const needle = filter.trim().toLowerCase()
  const orgProviders = (query.data ?? []).filter((connection) => {
    if (connection.scope !== 'org') return false
    if (
      status !== 'all' &&
      (connection.status === 'ready' && !needsProviderSetup(connection)) !== (status === 'ready')
    )
      return false
    if (!needle) return true
    const haystack =
      `${connection.label} ${providerBadgeLabel(connection)} ${connection.provider} ${connection.limits?.allowedModels?.join(' ') ?? ''}`.toLowerCase()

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
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-control/60 pb-4">
        <div className="-ml-2 min-w-0">
          <SearchBox
            filter={filter}
            onFilterChange={onFilterChange}
            label={t('Search AI providers')}
            placeholder={t('Search providers')}
          />
        </div>
        <UsageSwitch
          label={t('Provider status')}
          value={status}
          onChange={setStatus}
          options={
            [
              { value: 'all', label: t('All') },
              { value: 'ready', label: t('Configured') },
              { value: 'other', label: t('Not ready') },
            ] as const
          }
        />
      </div>
      <section aria-label={t('API keys')} className="pt-7">
        <h2 className="text-[14px] font-medium text-main">{t('Team API keys')}</h2>
        <p className="mt-1 mb-5 text-[13px] text-tertiary">
          {t(
            'Administrators control who can use each key. Sign in to subscriptions on each computer.',
          )}
        </p>
        {query.isError ? (
          <LoadFailed
            message={t('Could not load AI providers.')}
            onRetry={() => void query.refetch()}
          />
        ) : query.isLoading ? (
          <div aria-busy="true" className="h-16 animate-pulse rounded-lg bg-state-selected" />
        ) : orgProviders.length ? (
          <ProviderGroup
            providers={orgProviders}
            busyId={busyId}
            onShare={setSharing}
            onEdit={setEditing}
            onToggleDisabled={(conn) => void toggleDisabled(conn)}
            onRevoke={setRevoking}
          />
        ) : (
          <div className="border-y border-line-control/60 py-10 text-center text-[13px] text-tertiary">
            {needle || status !== 'all' ? (
              <>
                {t('No providers match your filters.')}
                <button
                  type="button"
                  className="ml-2 text-main hover:underline"
                  onClick={() => {
                    onFilterChange('')
                    setStatus('all')
                  }}
                >
                  {t('Clear filters')}
                </button>
              </>
            ) : isAdmin ? (
              t('Add an API key to connect your first provider.')
            ) : (
              t('No API keys have been shared with you.')
            )}
          </div>
        )}
      </section>

      {adding && (
        <AddProviderDialog teamId={teamId} onClose={() => onAdding(false)} onSaved={reload} />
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
    </>
  )
}
