import { ArrowRight } from '../../components/code/icons'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { AppLogo } from './CatalogPicker'
import { AddToolkit, Connections } from './composio-catalog'
import { categoryLabel } from './marketplace'
import { DetailSection, MarketplaceDetail } from './MarketplaceDetail'

import type { CatalogActions } from './composio-catalog'
import type { AppEntry, Connection } from './marketplace'
import type { TeamHomeViewProps } from './team-home-props'

const examples: Record<string, string[]> = {
  github: [
    t('Which pull requests are waiting for my review?'),
    t('Summarize the changes merged this week and flag any breaking changes.'),
    t('Find open issues without an owner and group them by priority.'),
  ],
  gmail: [
    t('Find the emails I need to answer today and explain why.'),
    t('Summarize the latest customer thread and list the open questions.'),
    t('Draft a reply to the most recent meeting invitation.'),
  ],
  googlecalendar: [
    t('Show me my next three meetings and who is attending.'),
    t('Find a free hour for focused work tomorrow afternoon.'),
    t('Check next week’s calendar for overlapping meetings.'),
  ],
  googledrive: [
    t('Find the most recent project plan and summarize the milestones.'),
    t('List documents shared with me this week.'),
    t('Compare the two latest proposals and highlight what changed.'),
  ],
  linear: [
    t('List my open issues and flag anything overdue.'),
    t('Summarize this cycle’s progress and the biggest blockers.'),
    t('Find high-priority issues that have no assignee.'),
  ],
}

type Props = Pick<TeamHomeViewProps, 'instaboxAccounts' | 'onOpenConnectorInfo' | 'onChat'> & {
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
  onChat,
}: Props) {
  const { toolkit } = app
  const accounts = connections.filter((row) => !row.direct && row.toolkit === app.slug)
  const computers = app.slug === 'instabox'
  const count = computers ? instaboxAccounts.length : accounts.length
  const categories = toolkit?.categories.map((category) => categoryLabel(category.name)).join(', ')
  const auth = toolkit?.authSchemes
    ?.map((scheme) => {
      if (scheme === 'OAUTH2') return 'OAuth 2.0'
      if (scheme === 'S2S_OAUTH2') return 'Server-to-server OAuth 2.0'
      if (scheme === 'API_KEY') return t('API key')

      return scheme.replaceAll('_', ' ')
    })
    .join(', ')
  const prompts = Object.hasOwn(examples, app.slug)
    ? examples[app.slug]
    : [
        t('What can I do with this connector? Give me three examples.'),
        t('Check what I can access and suggest a workflow for my team.'),
      ]

  const provider = computers ? t('Connector') : 'Composio'
  let connect = (
    <p role="status" className="text-secondary">
      {loading ? t('Loading…') : t('This item is unavailable.')}
    </p>
  )

  if (toolkit) connect = <AddToolkit toolkit={toolkit} actions={actions} />
  if (computers) {
    connect = (
      <Button size="sm" onClick={onBind}>
        {t('Connect instabox account')}
      </Button>
    )
  }

  return (
    <MarketplaceDetail
      title={app.name}
      kind={app.provider ? `${provider} · ${app.summary}` : provider}
      summary={app.provider ? '' : app.summary}
      artwork={<AppLogo app={app} size={34} />}
      actions={connect}
    >
      {toolkit && (
        <section
          aria-label={t('Example requests')}
          className="relative isolate overflow-hidden rounded-2xl bg-surface-sunken px-3 py-5 @[520px]:px-12 @[640px]:py-8"
        >
          <div
            aria-hidden
            className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_10%_20%,rgba(var(--color-accent-primary),0.48),transparent_54%),radial-gradient(ellipse_at_95%_95%,rgba(var(--color-avatar-peach),0.50),transparent_50%),radial-gradient(ellipse_at_65%_10%,rgba(var(--color-avatar-rose),0.24),transparent_63%)]"
          />
          <div className="mx-auto max-w-[510px] space-y-3">
            {prompts.map((prompt) => (
              <Button
                key={prompt}
                variant="plain"
                title={t('Open in chat')}
                className="flex w-full items-center gap-3 rounded-2xl bg-surface-sheet/95 px-3.5 py-3 text-left text-[14px] leading-[1.55] text-primary hover:bg-surface-raised"
                onClick={() => onChat(`${app.name} — ${prompt}`, { send: false })}
              >
                <span className="min-w-0 flex-1">
                  <span className="inline-flex items-center gap-1 align-middle font-medium text-link [&>span]:size-4 [&>span]:border-0 [&>span]:bg-transparent [&_img]:size-3.5 [&_svg]:size-3.5">
                    <AppLogo app={app} size={15} />
                    {app.name}
                  </span>{' '}
                  {prompt}
                </span>
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-state-selected">
                  <ArrowRight size={15} />
                </span>
              </Button>
            ))}
          </div>
        </section>
      )}
      {toolkit?.description && toolkit.description !== app.summary && (
        <p className="text-[14px] leading-6 [overflow-wrap:anywhere]">{toolkit.description}</p>
      )}
      <DetailSection
        title={
          <>
            {t('Connections')} <span className="ml-1 font-normal text-tertiary">{count}</span>
          </>
        }
      >
        {!count && (
          <p className="text-[13px] text-secondary">
            {loading ? t('Loading…') : t('No accounts connected yet.')}
          </p>
        )}
        {computers &&
          instaboxAccounts.map((row) => (
            <Button
              variant="plain"
              key={row.id}
              className="block w-full rounded-lg p-2 text-left text-sm hover:bg-state-hover"
              onClick={() =>
                onOpenConnectorInfo({ provider: 'instabox', connectorId: row.id, name: row.label })
              }
            >
              {row.label}
            </Button>
          ))}
        <Connections rows={accounts} actions={actions} />
        <p className="mt-3 text-[13px] leading-5 text-secondary">
          {t('Choose which accounts a Bot can use under Tools → Connectors.')}
        </p>
      </DetailSection>
      {toolkit && (
        <DetailSection title={t('Information')}>
          <dl className="grid grid-cols-[minmax(0,32%)_minmax(0,1fr)] gap-x-4 gap-y-3 text-[13px] [overflow-wrap:anywhere] [&_dt]:text-secondary">
            <dt>{t('Available tools')}</dt>
            <dd>{t('{n} tools', { n: toolkit.toolsCount })}</dd>
            {categories && (
              <>
                <dt>{t('Category')}</dt>
                <dd>{categories}</dd>
              </>
            )}
            {(auth || toolkit.noAuth) && (
              <>
                <dt>{t('Authentication')}</dt>
                <dd>{auth || t('No authentication')}</dd>
              </>
            )}
          </dl>
        </DetailSection>
      )}
    </MarketplaceDetail>
  )
}
