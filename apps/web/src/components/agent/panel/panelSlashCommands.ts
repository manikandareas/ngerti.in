import { useMemo } from 'react'

import { t } from '../../../i18n/index.ts'
import { agentAvatarPick } from '../../../lib/agentAvatarChoices.ts'
import { ATLAS_WEB_BASE_URL } from '../../../lib/webBaseUrl'

import type { SlashCommand } from './composerSlashCommands'
import type { PanelViewCtx } from './ctx'

/**
 * The panel's `/` actions: Codex's most used ones that Ngertiin already has a
 * control for, in Codex's order and wording. Each composer adds Model itself
 * when it has a model control.
 */
export function usePanelSlashCommands(c: PanelViewCtx): SlashCommand[] {
  const { activeTab, forkConversation, onOpenNgertiinLink, startNewChat, newChatLabel, teamId } = c
  const forkableSessionId =
    c.canFork && activeTab && !activeTab.unsaved ? activeTab.sessionId : undefined

  return useMemo(
    () => [
      { id: 'new', title: '/new', description: newChatLabel, run: startNewChat },
      ...(forkableSessionId
        ? [
            {
              id: 'fork',
              ...(agentAvatarPick(forkableSessionId)
                ? { title: t('Fork Bot'), description: t('Fork this Bot') }
                : { title: t('Fork task'), description: t('Fork this task') }),
              run: () => void forkConversation(forkableSessionId),
            },
          ]
        : []),
      ...(teamId && onOpenNgertiinLink
        ? [
            {
              id: 'memories',
              title: t('Memories'),
              description: t("Open your team's memories"),
              run: () => {
                onOpenNgertiinLink(
                  `${ATLAS_WEB_BASE_URL}/teams/${encodeURIComponent(teamId)}/agent/memories`,
                )
              },
            },
          ]
        : []),
    ],
    [forkConversation, forkableSessionId, onOpenNgertiinLink, startNewChat, newChatLabel, teamId],
  )
}
