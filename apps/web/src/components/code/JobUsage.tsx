import { useQuery } from '@tanstack/react-query'

import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { request, withQuery } from '../../workspace-request'

export function JobUsage({ teamId, id }: { teamId: string; id: string }) {
  const totals = useQuery({
    queryKey: [...queryKeys.team(teamId), 'job-usage', id],
    retry: false,
    queryFn: () =>
      request<{ totals: { turns: number; totalTokens: number; costUsd?: number } }>(
        withQuery(`/agent/triggers/${id}/usage`, { teamId }),
      ),
  }).data?.totals

  return (
    <p className="text-tertiary">
      {t('Last 7 days')} ·{' '}
      {totals?.turns
        ? `${totals.totalTokens.toLocaleString()} ${t('tokens reported')}`
        : t('Usage unknown')}
      {' · '}
      {totals?.costUsd !== undefined
        ? `${t('Estimated cost')} $${totals.costUsd.toFixed(4)}`
        : t('Cost unknown')}
    </p>
  )
}
