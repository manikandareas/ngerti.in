import { useQuery } from '@tanstack/react-query'
import { KeyRound, Plus, Trash2, Monitor, ArrowUpRight, ShieldCheck } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { SearchBox } from '../../components/Toolbar'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { request } from '../../workspace-request'
import { openMarketplace } from '../cloud/marketplace'
import {
  LoadFailed,
  SectionHeader,
  SettingsCard,
  SettingsGroup,
  SettingsRow,
} from '../settings/shared'

import { usePrivateAccess } from './access'
import { CredentialEditor } from './CredentialEditor'
import { CredentialRow } from './CredentialRow'
import { deviceHelp } from './deviceHelp'
import { WebsiteActivity, WebsiteActivityButton } from './WebsiteActivity'

import type { WebsiteCredential } from './access'

export function CredentialsSection({ teamId, userId }: { teamId: string; userId: string }) {
  const scope = usePrivateAccess(teamId)
  const [filter, setFilter] = useState('')
  const [editing, setEditing] = useState<WebsiteCredential | 'new'>()
  const [activity, setActivity] = useState<WebsiteCredential>()
  const [removing, setRemoving] = useState<WebsiteCredential>()
  const [working, setWorking] = useState<string>()
  const path = `/teams/${teamId}/website-credentials`
  const query = useQuery({
    queryKey: ['website-credentials', userId, teamId],
    gcTime: 0,
    retry: false,
    refetchInterval: 15_000,
    queryFn: ({ signal }) =>
      request<{ credentials: WebsiteCredential[] }>(path, 'GET', undefined, 15_000, signal),
  })
  const needle = filter.trim().toLowerCase()
  const rows =
    query.data?.credentials.filter((row) =>
      [row.name, row.origin, row.maskedUsername].some((value) =>
        value.toLowerCase().includes(needle),
      ),
    ) ?? []
  const unavailable = scope?.device.state === 'unsupported'
  const ready = scope?.device.state === 'ready'
  const refresh = async () => {
    await scope?.sync()
    await query.refetch()
  }

  async function change(row: WebsiteCredential, action: 'delete' | 'enable' | 'disable') {
    setWorking(row.id)
    try {
      const url = `${path}/${row.id}`

      if (action === 'delete') await request(url, 'DELETE', { revision: row.revision })
      else await request(`${url}/${action}`, 'POST', { revision: row.revision })
      setRemoving(undefined)
      await refresh()
    } catch {
      toast.error(t('Could not confirm the change. Check the latest status.'))
      await query.refetch()
    } finally {
      setWorking(undefined)
    }
  }

  return (
    <>
      <SectionHeader
        title={t('Credentials')}
        description={
          unavailable
            ? t(
                'You can review and revoke website logins here. Saving a login requires a trusted device with protected entry.',
              )
            : t(
                'Website logins are private to this workspace and Mac. Every use needs your approval.',
              )
        }
      />
      <SettingsGroup
        title={t('Website logins')}
        bare
        actions={
          !unavailable && (
            <Button
              size="sm"
              data-settings-row={t('Add credential')}
              onClick={() => {
                setEditing('new')
                if (!ready) void scope?.sync()
              }}
            >
              <Plus className="size-3.5" />
              {t('Add credential')}
            </Button>
          )
        }
      >
        <SettingsCard className="@container">
          {(needle || Boolean(query.data?.credentials.length)) && (
            <div className="px-4 py-3">
              <SearchBox
                fill
                filter={filter}
                onFilterChange={setFilter}
                label={t('Search credentials')}
              />
            </div>
          )}
          {query.isError ? (
            <div className="py-5">
              <LoadFailed
                message={t('Could not load credentials.')}
                onRetry={() => void refresh()}
              />
            </div>
          ) : query.isPending ? (
            <div
              aria-label={t('Loading…')}
              aria-busy="true"
              className="my-4 h-16 animate-pulse rounded-lg bg-state-selected"
            />
          ) : rows.length ? (
            <ul className="divide-y divide-line-control/60">
              {rows.map((row) => (
                <CredentialRow
                  key={row.id}
                  row={row}
                  canEdit={ready && row.deviceId === scope?.device.deviceId}
                  busy={working === row.id}
                  onEdit={() => setEditing(row)}
                  onActivity={() => setActivity(row)}
                  onToggle={() => void change(row, row.status === 'enabled' ? 'disable' : 'enable')}
                  onRemove={() => setRemoving(row)}
                />
              ))}
            </ul>
          ) : (
            <div className="flex flex-col items-center gap-2 px-2 py-10 text-center text-[13px] text-secondary">
              <span className="mb-1 grid size-10 place-items-center rounded-xl bg-surface-sunken">
                <KeyRound className="size-5" />
              </span>
              <p className="font-medium text-main">
                {needle ? t('No matching credentials') : t('No website logins yet')}
              </p>
              {needle ? (
                <Button variant="ghost" size="sm" onClick={() => setFilter('')}>
                  {t('Clear search')}
                </Button>
              ) : (
                <p className="max-w-xs text-xs text-tertiary">
                  {t('Saved accounts will appear here.')}
                </p>
              )}
            </div>
          )}
        </SettingsCard>
      </SettingsGroup>
      <SettingsGroup className="@container" title={t('Access and activity')}>
        <SettingsRow
          className="@[0px]:flex-col @[0px]:items-start @md:flex-row @md:items-center [&>div+div]:ml-10 @md:[&>div+div]:ml-0"
          icon={<Monitor className="size-4" />}
          label={unavailable ? t('Protected entry unavailable') : t('Mac Keychain')}
          description={deviceHelp(scope?.device.state)}
        >
          {!ready && scope?.device.state !== 'unsupported' && (
            <Button variant="secondary" size="sm" onClick={() => void refresh()}>
              {t('Check this Mac')}
            </Button>
          )}
        </SettingsRow>
        <SettingsRow
          className="@[0px]:flex-col @[0px]:items-start @md:flex-row @md:items-center [&>div+div]:ml-10 @md:[&>div+div]:ml-0"
          icon={<ShieldCheck className="size-4" />}
          label={t('My credential activity')}
          description={t('Review sign-in requests and changes to saved logins.')}
        >
          <WebsiteActivityButton teamId={teamId} compact />
        </SettingsRow>
      </SettingsGroup>
      <button
        type="button"
        onClick={() => openMarketplace(undefined, teamId)}
        className="mt-5 inline-flex items-center gap-1 rounded text-left text-xs text-secondary hover:text-main hover:underline focus-visible:ring-2 focus-visible:ring-line-focus"
      >
        {t('Connect GitHub, Google and other apps in Marketplace.')}
        <ArrowUpRight className="size-3.5 shrink-0" />
      </button>
      {editing && (
        <CredentialEditor
          credential={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => void refresh()}
        />
      )}
      {activity && (
        <WebsiteActivity
          teamId={teamId}
          id={activity.id}
          name={activity.name}
          onClose={() => setActivity(undefined)}
        />
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        icon={<Trash2 className="size-4" />}
        destructive
        title={t('Delete credential?')}
        description={
          <>
            {removing && (
              <div className="mb-3 rounded-lg bg-surface-sunken px-3 py-2 [overflow-wrap:anywhere]">
                <bdi className="block font-medium text-main">{removing.name}</bdi>
                <bdi dir="ltr">{new URL(removing.origin).host}</bdi> ·{' '}
                <bdi>{removing.maskedUsername}</bdi>
              </div>
            )}
            {t('Access stops immediately. Keychain removal is confirmed when this Mac reconnects.')}
          </>
        }
        confirmLabel={t('Delete')}
        onClose={() => setRemoving(undefined)}
        onConfirm={() => removing && change(removing, 'delete')}
      />
    </>
  )
}
