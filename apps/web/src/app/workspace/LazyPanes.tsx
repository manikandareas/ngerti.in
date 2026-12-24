import { lazy, Suspense } from 'react'

import { t } from '../../i18n'

import type { ComponentProps } from 'react'

// Keep the shell and existing conversations mounted while the first pane loads.
const Main = lazy(() =>
  import('./WorkspaceMainPane').then((m) => ({ default: m.WorkspaceMainPane })),
)
const Agent = lazy(() =>
  import('./WorkspaceAgentPane').then((m) => ({ default: m.WorkspaceAgentPane })),
)
const Page = lazy(() => import('./PaneAgentPage').then((m) => ({ default: m.PaneAgentPage })))

function Loading() {
  return (
    <div role="status" className="m-auto text-sm text-secondary">
      {t('Loading…')}
    </div>
  )
}

export function WorkspaceMainPane(props: ComponentProps<typeof Main>) {
  return (
    <Suspense fallback={<Loading />}>
      <Main {...props} />
    </Suspense>
  )
}

export function WorkspaceAgentPane(props: ComponentProps<typeof Agent>) {
  return (
    <Suspense fallback={props.foreground && !props.ws.mainPageOpen ? <Loading /> : null}>
      <Agent {...props} />
    </Suspense>
  )
}

export function PaneAgentPage(props: ComponentProps<typeof Page>) {
  return (
    <Suspense fallback={props.active && props.tab.active === 'team.agent' ? <Loading /> : null}>
      <Page {...props} />
    </Suspense>
  )
}
