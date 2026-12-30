import clsx from 'clsx'
import { useEffect, useRef } from 'react'

import { t } from '../../i18n'
import { Button } from '../ui/button'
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
  newMenu,
  toggle,
}: {
  mode: WorkMode
  attention: boolean
  change: (mode: WorkMode) => void
  newMenu: React.ReactNode
  toggle?: React.ReactNode
}) {
  const hover = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  function cancelHover() {
    clearTimeout(hover.current)
    hover.current = undefined
  }
  useEffect(() => cancelHover, [mode])

  return (
    <div className="group titlebar-no-drag flex h-9 shrink-0 items-center gap-3 px-4">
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
            'relative h-9 text-[19px] font-semibold tracking-tight transition-colors rounded-sm focus-visible:outline-line-active',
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
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {toggle}
        {mode === 'flow' && newMenu}
      </div>
    </div>
  )
}
