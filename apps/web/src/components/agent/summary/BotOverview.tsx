import { ArrowLeft, Settings2 } from 'lucide-react'
import { useRef, useState } from 'react'

import { t } from '../../../i18n'
import { useBotAccessAsks } from '../../../lib/botDetailsPanel'
import { PixelLandscape } from '../../secondary-sidebar/PixelLandscape'
import { iconButton } from '../../secondary-sidebar/rows'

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
  const gear = useRef<HTMLButtonElement>(null)

  const [lastAsk, setLastAsk] = useState(asks)

  if (lastAsk !== asks) {
    setLastAsk(asks)
    if (asks) setConfiguring(true)
  }

  return (
    <div className="bot-overview flex flex-col gap-3">
      <div hidden={configuring}>
        <PixelLandscape />
        <div className="flex items-center gap-2 px-2 pb-5 pt-2">
          {identity}
          <button
            type="button"
            ref={gear}
            className={iconButton}
            title={t('Bot Settings')}
            aria-label={t('Bot Settings')}
            onClick={() => setConfiguring(true)}
          >
            <Settings2 className="size-4" />
          </button>
        </div>
        <div className="bot-sections">{children}</div>
      </div>
      {configuring && (
        <div className="bot-settings flex min-w-0 flex-col gap-6 px-1">
          <div className="flex items-center gap-1 text-sm font-semibold text-main">
            <button
              type="button"
              autoFocus
              className={iconButton}
              aria-label={t('Back')}
              onClick={() => {
                setConfiguring(false)
                requestAnimationFrame(() => gear.current?.focus())
              }}
            >
              <ArrowLeft className="size-4" />
            </button>
            {t('Bot Settings')}
          </div>
          {settings}
        </div>
      )}
    </div>
  )
}
