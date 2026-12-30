import { useLayoutEffect } from 'react'

import { useProactiveSettings } from '../../api/proactive'
import { recentBotChat } from '../../components/channels/botChats'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { setSidebarMode } from '../../components/sidebar/sidebarModeStore'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { setWorkMode, workMode } from './code/workMode'

import type { WorkspaceStore } from './store/workspaceStore'

/** Use the same authorized, activity-sorted listing as the sidebar. No chat is created here. */
export function OpeningBotChat({
  teamId,
  paneId,
  store,
}: {
  teamId: string
  paneId: string
  store: WorkspaceStore
}) {
  const listing = useAgentSessions(teamId, false)
  const chief = useProactiveSettings(teamId)
  const rows = listing.data
  const settings = chief.data

  useLayoutEffect(() => {
    const current = store.getState()

    if (!current.openingBotChat || current.teamScope?.teamId !== teamId) return
    // Show Flow during the lookup, even when the last visit ended in a Code draft.
    setWorkMode(teamId, paneId, { mode: 'flow' })
    if (listing.isError || !rows) return
    const saved = workMode(teamId, paneId)
    const chat = recentBotChat(rows, teamId, saved.lastBotChat ?? saved.flow)

    // Initial setup can provision the owner's first DM after the sidebar request.
    if (!chat && chief.isPending) return
    const setup = settings?.status === 'setup' ? settings.dmChannelId : undefined
    const sessionId = chat?.sessionId ?? setup ?? null

    setSidebarMode(teamId, 0)
    setWorkMode(teamId, paneId, { flow: sessionId })
    store.actions.selectSession(sessionId, { teamId })
  }, [store, teamId, paneId, rows, settings, chief.isPending, listing.isError])

  return (
    <div role="status" className="m-auto text-sm text-secondary">
      {listing.isError ? (
        <Button variant="secondary" onClick={() => void listing.refetch()}>
          {t('Retry')}
        </Button>
      ) : (
        t('Loading…')
      )}
    </div>
  )
}
