import { queryOptions, useQuery } from '@tanstack/react-query'

import { locale } from '../i18n'
import { queryKeys } from '../lib/query/keys'
import { request, withQuery } from '../workspace-request'

export type ProactiveSettings = {
  status: 'setup' | 'ready' | 'needs_selection' | 'repair'
  setupRuntimeId?: string
  setupConnectionId?: string
  chiefRevision: number
  revision: number
  chiefBotId?: string
  dmChannelId?: string
  chiefName?: string
  timeZone: string
  activeHours: { from: number; until: number }
  candidates: { sessionId: string; title: string }[]
  differingSchedules: boolean
  deliveryWarning: boolean
  notificationWarning?: boolean
}

export function proactiveSettingsQuery(teamId: string) {
  return queryOptions({
    queryKey: queryKeys.proactive(teamId),
    queryFn: ({ signal }) =>
      request<ProactiveSettings>(
        withQuery('/agent/proactive', {
          teamId,
          locale,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
        'GET',
        undefined,
        30_000,
        signal,
      ),
    staleTime: 10_000,
  })
}

export function useProactiveSettings(teamId: string, poll = false) {
  return useQuery({
    ...proactiveSettingsQuery(teamId),
    enabled: Boolean(teamId),
    refetchInterval: poll ? 30_000 : false,
  })
}

export type FirstBotSetup = {
  name: string
  avatar: string
  initialSessionConfig?: import('./session-config-types').SessionConfigPick
}

export function startChiefIntroduction(
  teamId: string,
  expectedChiefRevision: number,
  runtimeId: string | undefined,
  providerConnectionId?: string,
  firstBot?: FirstBotSetup,
) {
  return request<{ started: boolean }>(
    withQuery('/agent/proactive/introduction', { teamId }),
    'POST',
    {
      expectedChiefRevision,
      runtimeId,
      providerConnectionId,
      firstBot,
    },
  )
}

export function saveCommunicationHours(
  teamId: string,
  changes: {
    expectedRevision: number
    timeZone: string
    activeHours: ProactiveSettings['activeHours']
  },
) {
  return request<ProactiveSettings>(withQuery('/agent/proactive', { teamId }), 'PATCH', changes)
}
