import { Archive } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../../i18n'
import { agentAvatarPick } from '../../../lib/agentAvatarChoices'
import { archiveChat } from '../../../lib/archiveChat'
import { announceChatArchived } from '../../../lib/chatArchiveEvents'
import { iconButton } from '../../secondary-sidebar/rows'
import { Tooltip } from '../../ui/tooltip'
import { Button } from '../../ui/button'
import { toast } from '../../ui/toast'

import { SummarySection } from './ChatSummaryRows'

import type { AgentConversation } from '../../../api/agent-types'

export function ChatSummaryTaskActions({
  conversation,
  teamId,
  compact = false,
}: {
  conversation: AgentConversation
  teamId: string
  compact?: boolean
}) {
  const [archiving, setArchiving] = useState(false)

  const canArchive =
    conversation.canArchive ?? (conversation.isOwner !== false || conversation.canManage)

  if (
    !canArchive ||
    conversation.kind === 'channel' ||
    conversation.avatar ||
    conversation.archivedAt
  ) {
    return null
  }
  const sessionId = conversation.sessionId

  async function archive() {
    setArchiving(true)
    try {
      await archiveChat(sessionId, teamId)
      announceChatArchived({ sessionId, teamId })
    } catch (error) {
      toast.apiError(
        agentAvatarPick(sessionId) ? t('Could not archive Bot') : t('Could not archive task'),
        error,
      )
    } finally {
      setArchiving(false)
    }
  }

  if (compact)
    return (
      <Tooltip side="bottom" content={t('Archive')}>
        <button
          type="button"
          aria-label={t('Archive')}
          disabled={archiving}
          onClick={() => void archive()}
          className={iconButton}
        >
          <Archive className="size-3.5" />
        </button>
      </Tooltip>
    )

  return (
    <SummarySection title={t('Task actions')}>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" disabled={archiving} onClick={() => void archive()}>
          <Archive className="size-3.5" />
          {t('Archive')}
        </Button>
      </div>
    </SummarySection>
  )
}
