import { t } from '../../i18n'
import { HistoryPages } from '../agent/panel/HistoryPages'

import { ChannelMessages } from './ChannelMessages'

import type { ChannelPaneModel } from './useChannelPane.ts'

/** What came before the loaded messages, a page at a time once asked for. */
export function EarlierMessages({ channelPane }: { channelPane: ChannelPaneModel }) {
  const {
    teamId,
    channelId,
    user,
    bot,
    agents,
    detail,
    historyOpen,
    setHistoryOpen,
    onOpenSession,
    onOpenNgertiinLink,
  } = channelPane
  const before = detail?.messagesFirstIndex ?? 0

  if (before <= 0) return null

  return (
    <>
      <div data-earlier-messages className="py-2 text-center text-xs text-tertiary">
        <button className="hover:text-main" onClick={() => setHistoryOpen(true)}>
          {t('Browse earlier messages')}
        </button>
      </div>
      {historyOpen && (
        <HistoryPages
          sessionId={channelId}
          teamId={teamId}
          before={before}
          onClose={() => setHistoryOpen(false)}
        >
          {(older) => (
            <ChannelMessages
              botId={bot}
              messages={older}
              events={[]}
              agents={agents}
              viewerId={user.id}
              teamId={teamId}
              onOpenSession={onOpenSession}
              onOpenNgertiinLink={onOpenNgertiinLink}
              channelId={channelId}
            />
          )}
        </HistoryPages>
      )}
    </>
  )
}
