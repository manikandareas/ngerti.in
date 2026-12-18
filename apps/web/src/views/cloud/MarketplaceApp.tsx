import { ArrowLeft } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { credentialFor } from '../settings/personalCredentials'

import { AppLogo } from './CatalogPicker'
import { AddToolkit, Connections } from './composio-catalog'
import { PersonalConnection } from './PersonalConnection'

import type { CatalogActions } from './composio-catalog'
import type { AppEntry, Connection } from './marketplace'
import type { TeamHomeViewProps } from './team-home-props'
import type { PersonalCredential } from '../../types'

type Props = Pick<
  TeamHomeViewProps,
  | 'team'
  | 'githubInstallations'
  | 'linearWorkspaces'
  | 'instaboxAccounts'
  | 'onOpenSettingsSection'
  | 'onOpenConnectorInfo'
  | 'onChanged'
> & {
  app: AppEntry
  actions: CatalogActions
  personal: PersonalCredential[] | null
  connections: Connection[]
  onBind: () => void
  onBack: () => void
}
export function MarketplaceApp({
  team,
  app,
  actions,
  personal,
  connections,
  onBind,
  onBack,
  githubInstallations,
  linearWorkspaces,
  instaboxAccounts,
  onOpenSettingsSection,
  onOpenConnectorInfo,
  onChanged,
}: Props) {
  return (
    <div className="mx-auto max-w-2xl">
      <button
        className="mb-6 flex items-center gap-1 rounded-md text-[13px] text-secondary hover:text-main"
        onClick={onBack}
      >
        <ArrowLeft size={15} />
        {t('Marketplace')}
      </button>
      <div className="flex items-center gap-3">
        <AppLogo app={app} />
        <div className="min-w-0">
          <h1 className="text-xl font-medium text-main">{app.name}</h1>
          <p className="text-[13px] text-secondary">{app.summary}</p>
        </div>
      </div>
      {app.provider && personal && (
        <PersonalConnection
          key={app.provider}
          team={team}
          provider={app.provider}
          credential={credentialFor(personal, app.provider, team.id)}
          onSettings={onOpenSettingsSection}
          onChanged={onChanged}
        />
      )}
      {app.slug === 'github' &&
        githubInstallations.map((row) => (
          <div key={row.id} className="border-b border-line-control/55 py-4 text-[13px] text-main">
            {t('Workspace')} · GitHub App · {row.accountLogin}
            <p className="text-xs text-secondary">
              {row.targetType === 'selected' ? t('Selected repositories') : t('All repositories')}
            </p>
          </div>
        ))}
      {app.slug === 'linear' &&
        linearWorkspaces.map((row) => (
          <div key={row.id} className="border-b border-line-control/55 py-4 text-[13px] text-main">
            {t('Workspace')} · Linear · {row.workspaceName}
            <p className="text-xs text-secondary">
              {[row.accountName, row.scope].filter(Boolean).join(' · ')}
            </p>
          </div>
        ))}
      {app.slug === 'instabox' && (
        <div className="space-y-2 py-4">
          {instaboxAccounts.map((row) => (
            <button
              key={row.id}
              className="block w-full rounded-lg p-2 text-left text-sm hover:bg-state-hover"
              onClick={() =>
                onOpenConnectorInfo({
                  provider: 'instabox',
                  connectorId: row.id,
                  name: row.label,
                })
              }
            >
              {row.label}
            </button>
          ))}
          <Button size="sm" variant="secondary" onClick={onBind}>
            {t('Connect instabox account')}
          </Button>
        </div>
      )}
      <Connections
        rows={connections.filter((row) => !row.direct && row.toolkit === app.slug)}
        actions={actions}
      />
      {app.toolkit && <AddToolkit toolkit={app.toolkit} actions={actions} />}
      <p className="mt-4 text-xs leading-relaxed text-secondary">
        {t('Choose which connections a Bot can use in its credential picker.')}
      </p>
    </div>
  )
}
