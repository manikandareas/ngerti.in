import { Wrench } from '../../components/code/icons'
import { t } from '../../i18n'

import { ConnectionActions, Connections, CustomMcp } from './composio-catalog'
import { DetailSection, MarketplaceDetail } from './MarketplaceDetail'

import type { CatalogActions } from './composio-catalog'
import type { Connection } from './marketplace'

export function McpPage({
  server,
  direct,
  actions,
  back,
}: {
  server?: Connection
  direct: Connection[]
  actions: CatalogActions
  back: () => void
}) {
  return (
    <MarketplaceDetail
      kind={server ? t('Custom MCP') : t('Connector')}
      title={server?.label ?? t('Custom MCP')}
      summary={server ? '' : t('Connect directly to a remote HTTPS MCP server.')}
      artwork={
        <span className="grid place-items-center bg-surface-sunken">
          <Wrench />
        </span>
      }
      actions={server && <ConnectionActions row={server} actions={actions} onDisconnected={back} />}
    >
      {server ? (
        <DetailSection title={t('Information')}>
          <dl className="grid grid-cols-[minmax(0,30%)_minmax(0,1fr)] gap-x-4 gap-y-3 text-[13px] [&_dt]:text-secondary">
            <dt>{t('Status')}</dt>
            <dd>{server.status === 'active' ? t('Connected') : t('Awaiting authorization')}</dd>
            <dt>{t('Scope')}</dt>
            <dd>{server.scope === 'personal' ? t('Personal') : t('Workspace')}</dd>
          </dl>
          <p className="mt-6 text-[13px] leading-5 text-secondary">
            {t('Choose which accounts a Bot can use under Tools → Connectors.')}
          </p>
        </DetailSection>
      ) : (
        <>
          {actions.canConnect ? (
            <CustomMcp actions={actions} />
          ) : (
            <p>{t('You do not have permission to add connections.')}</p>
          )}
          <DetailSection title={t('Connected servers')}>
            {direct.length ? (
              <Connections actions={actions} rows={direct} />
            ) : (
              <p className="text-secondary">{t('No MCP servers connected yet.')}</p>
            )}
          </DetailSection>
        </>
      )}
    </MarketplaceDetail>
  )
}
