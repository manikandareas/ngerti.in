import { KeyRound, Layers, Wrench } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { AppLogo } from './CatalogPicker'
import { AddToolkit, Connections } from './composio-catalog'
import { DetailSection, MarketplaceDetail } from './MarketplaceDetail'

import type { CatalogActions } from './composio-catalog'
import type { AppEntry, Connection } from './marketplace'
import type { TeamHomeViewProps } from './team-home-props'

type Props = Pick<TeamHomeViewProps, 'instaboxAccounts' | 'onOpenConnectorInfo'> & {
  loading: boolean
  app: AppEntry
  actions: CatalogActions
  connections: Connection[]
  onBind: () => void
}
export function MarketplaceApp({
  loading,
  app,
  actions,
  connections,
  onBind,
  instaboxAccounts,
  onOpenConnectorInfo,
}: Props) {
  const { toolkit } = app
  const accounts = connections.filter((row) => !row.direct && row.toolkit === app.slug)
  const categories = toolkit?.categories.map((category) => category.name).join(', ')
  const auth = toolkit?.authSchemes
    ?.map((scheme) => {
      if (scheme === 'OAUTH2') return 'OAuth 2.0'
      if (scheme === 'API_KEY') return t('API key')

      return scheme.replaceAll('_', ' ')
    })
    .join(', ')

  return (
    <MarketplaceDetail
      kind={t('Connector')}
      title={app.name}
      summary={app.summary}
      artwork={
        <div className="text-primary [&>span]:size-16 [&>span]:rounded-2xl [&>span]:border-0 [&>span]:shadow-sm [&_img]:size-9 [&_svg]:size-9 @[480px]:[&>span]:size-[86px] @[480px]:[&>span]:rounded-[20px] @[480px]:[&_img]:size-12 @[480px]:[&_svg]:size-12">
          <AppLogo app={app} />
        </div>
      }
      aside={
        <>
          {toolkit && actions.canConnect ? (
            <AddToolkit toolkit={toolkit} actions={actions} />
          ) : !toolkit && app.slug !== 'instabox' ? (
            <p role="status">{loading ? t('Loading…') : t('This item is unavailable.')}</p>
          ) : (
            <h2 className="text-[16px] font-semibold tracking-[-0.02em]">{t('Bot access')}</h2>
          )}
          <p className="text-secondary">
            {t('Choose which accounts a Bot can use under Tools → Connectors.')}
          </p>
        </>
      }
    >
      {toolkit && (
        <DetailSection title={t('About this connector')}>
          <dl className="space-y-3 text-[13px] [&>div]:flex [&>div]:flex-wrap [&>div]:gap-x-4 [&>div]:gap-y-1 [&_dd]:min-w-0 [&_dd]:flex-1 [&_dd]:basis-36 [&_dd]:font-medium [&_dt]:flex [&_dt]:w-36 [&_dt]:items-center [&_dt]:gap-2 [&_dt]:text-secondary">
            <div>
              <dt>
                <Wrench size={15} />
                {t('Available tools')}
              </dt>
              <dd>{t('{n} tools', { n: toolkit.toolsCount })}</dd>
            </div>
            {categories && (
              <div>
                <dt>
                  <Layers size={15} />
                  {t('Category')}
                </dt>
                <dd>{categories}</dd>
              </div>
            )}
            {(auth || toolkit.noAuth) && (
              <div>
                <dt>
                  <KeyRound size={15} />
                  {t('Authentication')}
                </dt>
                <dd>{auth || t('No authentication')}</dd>
              </div>
            )}
          </dl>
        </DetailSection>
      )}
      <DetailSection title={t('Connections')}>
        {!accounts.length && app.slug !== 'instabox' && (
          <p className="text-[13px] text-secondary">
            {loading ? t('Loading…') : t('No accounts connected yet.')}
          </p>
        )}
        {app.slug === 'instabox' && (
          <div className="space-y-2 py-4">
            {instaboxAccounts.map((row) => (
              <Button
                variant="plain"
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
              </Button>
            ))}
            <Button size="sm" variant="secondary" onClick={onBind}>
              {t('Connect instabox account')}
            </Button>
          </div>
        )}
        <Connections rows={accounts} actions={actions} />
      </DetailSection>
    </MarketplaceDetail>
  )
}
