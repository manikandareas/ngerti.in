import { LayoutList, Settings2 } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../../i18n'
import { useBotAccessAsks } from '../../../lib/botDetailsPanel'
import { PixelOffice } from '../../secondary-sidebar/PixelOffice'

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
  const asks = useBotAccessAsks()
  const [configuring, setConfiguring] = useState(Boolean(asks))
  const [settingsMounted, setSettingsMounted] = useState(Boolean(asks))

  const [lastAsk, setLastAsk] = useState(asks)

  if (lastAsk !== asks) {
    setLastAsk(asks)
    if (asks) setConfiguring(true)
  }
  if (configuring && !settingsMounted) setSettingsMounted(true)

  const tabs = [
    { settings: false, label: t('Overview'), icon: <LayoutList className="size-4" /> },
    { settings: true, label: t('Bot Settings'), icon: <Settings2 className="size-4" /> },
  ]

  return (
    <div className="bot-overview flex flex-col gap-3">
      <div className="bot-hero relative flex flex-col items-center px-2 pb-2">
        <div className="bot-hero-banner px-corners w-full">
          <PixelOffice layout="profile" />
        </div>
        {identity}
      </div>
      <div role="tablist" aria-label={t('Bot details')} className="bot-tabs px-corners mx-2 flex">
        {tabs.map((tab) => (
          <button
            key={tab.label}
            type="button"
            role="tab"
            aria-selected={configuring === tab.settings}
            onClick={() => setConfiguring(tab.settings)}
            className="bot-tab-pill px-corners flex h-9 min-w-0 flex-1 items-center justify-center gap-2 text-[13px] font-medium text-tertiary outline-none hover:text-main focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-line-focus aria-selected:text-main"
          >
            {tab.icon}
            <span className="truncate">{tab.label}</span>
          </button>
        ))}
      </div>
      <div role="tabpanel" hidden={configuring} className="bot-sections">
        {children}
      </div>
      {settingsMounted && (
        <div
          role="tabpanel"
          hidden={!configuring}
          className={`bot-settings min-w-0 flex-col gap-6 px-1 pt-2 ${configuring ? 'flex' : 'hidden'}`}
        >
          {settings}
        </div>
      )}
    </div>
  )
}
