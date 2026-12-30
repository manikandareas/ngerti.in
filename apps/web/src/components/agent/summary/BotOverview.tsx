import { useState } from 'react'

import { useConversationSidebar } from '../../../app/workspace/ConversationSidebarContext'
import { t } from '../../../i18n'
import { useBotAccessAsks } from '../../../lib/botDetailsPanel'

import type { ReactNode } from 'react'

export function BotOverview({
  identity,
  settings,
  children,
}: {
  identity: ReactNode
  settings: ReactNode
  children: ReactNode
}) {
  const sidebar = useConversationSidebar()
  const asks = useBotAccessAsks()
  const [configuring, setConfiguring] = useState(Boolean(asks))
  const [settingsMounted, setSettingsMounted] = useState(Boolean(asks))
  const [lastAsk, setLastAsk] = useState(asks)

  if (lastAsk !== asks) {
    setLastAsk(asks)
    if (asks) setConfiguring(true)
  }
  if (configuring && !settingsMounted) setSettingsMounted(true)

  const view = sidebar?.tool ?? (configuring ? 'Advanced' : 'Details')
  const showDetails = (advanced: boolean) => {
    setConfiguring(advanced)
    if (sidebar?.tool) sidebar.selectDetails()
  }

  return (
    <div className="bot-overview flex shrink-0 flex-col gap-5">
      <div className="relative flex flex-col items-center gap-1 px-2">{identity}</div>
      <nav
        aria-label={t('Bot details')}
        className="flex flex-wrap items-center justify-center gap-1"
      >
        <button
          type="button"
          className="bot-tab"
          aria-pressed={view === 'Details'}
          onClick={() => showDetails(false)}
        >
          {t('Details')}
        </button>
        {sidebar?.openBotComputer && (
          <button
            type="button"
            className="bot-tab"
            aria-pressed={view === 'Computer'}
            onClick={sidebar.openBotComputer}
          >
            {t('Computer')}
          </button>
        )}
        <button
          type="button"
          className="bot-tab"
          aria-pressed={view === 'Advanced'}
          onClick={() => showDetails(true)}
        >
          {t('Advanced')}
        </button>
      </nav>
      <div hidden={view !== 'Details'} className="bot-sections">
        {children}
      </div>
      {settingsMounted && (
        <div hidden={view !== 'Advanced'} className="bot-settings">
          {settings}
        </div>
      )}
    </div>
  )
}
