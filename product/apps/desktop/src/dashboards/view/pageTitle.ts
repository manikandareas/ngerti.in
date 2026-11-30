import { t } from '../../i18n/index.ts'

import type { NgertiinDashboardRef } from '../../lib/appRoutes'

export const DASHBOARDS_TITLE = t('Custom boards')

export function dashboardsPageTitle({
  ngertiinDashboard,
  ngertiinDashboards,
  restoredTitle,
}: {
  ngertiinDashboard: NgertiinDashboardRef | null
  ngertiinDashboards: { id: string; name: string }[] | undefined
  restoredTitle: string | undefined
}): string {
  if (!ngertiinDashboard) return DASHBOARDS_TITLE

  const listed = ngertiinDashboards?.find((d) => d.id === ngertiinDashboard.dashboardId)

  if (listed) return listed.name
  // A restored ref carries the name from when it was pushed (or a URL
  // placeholder); the title persisted with the tab is fresher until the list loads.
  if (ngertiinDashboards === undefined && restoredTitle) return restoredTitle

  return ngertiinDashboard.dashboardName
}
