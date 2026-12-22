import { useEffect, useRef } from 'react'
import clsx from 'clsx'

import { t } from '../../i18n'
import { comboText } from '../../lib/platform'
import { Plus } from '../code/icons'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'
import { StatusDot } from '../ui/status-dot'

import type { WorkMode } from '../../app/workspace/code/workMode'

function preloadCodeWorkspace() {
  // A failed speculative load is handled by the normal lazy import on navigation.
  void import('../../app/workspace/code/CodeWorkspace').catch(() => undefined)
}

export function ModeTitle({
  mode,
  attention,
  change,
  create,
}: {
  mode: WorkMode
  attention: boolean
  change: (mode: WorkMode) => void
  create: () => void
}) {
  const hover = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  function cancelHover() {
    clearTimeout(hover.current)
    hover.current = undefined
  }
  useEffect(() => cancelHover, [mode])

  return (
    <div className="titlebar-no-drag flex items-end gap-3 px-4 pb-2.5 pt-0.5">
      {(['flow', 'code'] as const).map((m) => (
        <Button
          variant="plain"
          key={m}
          type="button"
          aria-pressed={mode === m}
          onPointerEnter={(event) => {
            if (m !== 'code' || mode !== 'flow' || event.pointerType === 'touch') return
            cancelHover()
            hover.current = setTimeout(preloadCodeWorkspace, 180)
          }}
          onPointerLeave={cancelHover}
          onPointerCancel={cancelHover}
          onPointerDown={cancelHover}
          onFocus={m === 'code' && mode === 'flow' ? preloadCodeWorkspace : undefined}
          onClick={() => change(m)}
          className={clsx(
            'relative text-[19px] font-semibold tracking-tight transition-colors rounded-sm focus-visible:outline-line-active',
            mode === m ? 'text-primary' : 'text-tertiary hover:text-secondary',
          )}
        >
          {m === 'flow' ? 'Flow' : 'Code'}
          {m === 'code' && mode === 'flow' && attention && (
            <StatusDot
              tone="attention"
              label={t('A Code Task needs you')}
              className="absolute -right-2 top-1"
            />
          )}
        </Button>
      ))}
      {mode === 'flow' && (
        <span className="ml-auto pb-0.5">
          <IconButton
            label={t('New chat')}
            shortcut={comboText('mod+n')}
            icon={<Plus />}
            onClick={create}
          />
        </span>
      )}
    </div>
  )
}
