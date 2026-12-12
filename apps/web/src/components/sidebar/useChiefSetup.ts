import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { useProactiveSettings } from '../../api/proactive'
import { t } from '../../i18n'
import { queryKeys } from '../../lib/query/keys'
import { markChannel } from '../channels/channelKind'
import { toast } from '../ui/toast'

export function useChiefSetup(teamId: string) {
  const client = useQueryClient()
  const { data } = useProactiveSettings(teamId, true)
  const seen = useRef<string | undefined>(undefined)

  useEffect(() => {
    if (!data) return
    const key = [
      teamId,
      data.chiefRevision,
      data.dmChannelId,
      data.status,
      data.deliveryWarning,
    ].join('/')

    if (seen.current === key) return
    seen.current = key
    if (data.dmChannelId) markChannel(data.dmChannelId)
    void client.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
    if (data.status === 'needs_selection') {
      toast.error(
        t('Choose a Chief of Staff'),
        t(
          'Open a private Bot’s menu and choose Make Chief of Staff. Updates will wait for your choice.',
        ),
      )
    } else if (data.deliveryWarning) {
      toast.error(t('Updates are waiting'), t('Your private delivery channel is being repaired.'))
    }
  }, [client, teamId, data])

  return data
}
