import { t } from '../../i18n'
import { PageMeta } from '../pageMeta'
import { renderTeamToolPages } from './teamToolPages'

import type { ScopeContentProps } from './context'

export function ScopeContent(props: ScopeContentProps) {
  const renderPage = (
    pageKey: string,
    title: string,
    icon: React.ReactNode,
    content: React.ReactNode,
  ) => (
    <PageMeta pageKey={pageKey} title={title} icon={icon}>
      {content}
    </PageMeta>
  )
  const content = renderTeamToolPages({ ...props, renderPage })

  if (content !== undefined) return <>{content}</>

  return <div className="flex flex-1 items-center justify-center p-6 text-sm text-tertiary">{t('This page is no longer available.')}</div>
}
