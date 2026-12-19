import clsx from 'clsx'
import {
  Globe,
  Maximize2,
  Minimize2,
  Monitor,
  PanelRight,
  PictureInPicture2,
  X,
} from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { t } from '../../../i18n'
import { IconButton } from '../../ui/icon-button'
import { AgentMessageRow } from '../AgentMessageRow'

import type { MessageAgent } from '../AgentMessageRow'
import type { ReactNode } from 'react'

type Mode = 'compact' | 'side' | 'full'

export function PreviewSurface({
  agent,
  task,
  title,
  browser,
  floating,
  room,
  onClose,
  children,
}: {
  agent: MessageAgent
  task: boolean
  title: string
  browser: boolean
  floating: boolean
  room: number
  onClose: () => void
  children: ReactNode | ((compact: boolean, header: HTMLDivElement | null) => ReactNode)
}) {
  const [mode, setMode] = useState<Mode>('compact')
  const [header, setHeader] = useState<HTMLDivElement | null>(null)
  const [menu, setMenu] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const controls = useRef<HTMLDivElement>(null)
  const [host] = useState(() => {
    const node = document.createElement('div')

    node.className = 'agent-preview-host contents'

    return node
  })
  const compact = mode === 'compact'
  const full = mode === 'full'

  // Move one live surface between the transcript and its own workspace pane.
  // Keeping the portal target stable preserves the desktop connection and input lease.
  useLayoutEffect(() => {
    const slot = anchor.current
    const shell = slot?.closest('.workspace-conversation-surface')

    if (!slot) return
    const target = compact ? slot : (shell ?? slot)

    target.appendChild(host)

    return () => host.remove()
  }, [compact, floating, host])

  function switchMode(next: Mode) {
    setMenu(false)
    setMode(next)
  }

  const actions = (
    <>
      {compact ? (
        <IconButton
          size="sm"
          label={t('Open in side panel')}
          icon={<PanelRight />}
          onClick={() => switchMode('side')}
        />
      ) : (
        <IconButton
          label={floating ? t('Float preview') : t('Return to chat')}
          icon={<PictureInPicture2 />}
          onClick={() => switchMode('compact')}
        />
      )}
      <IconButton
        size={compact ? 'sm' : 'md'}
        label={full ? t('Restore side panel') : t('Maximize preview')}
        icon={full ? <Minimize2 /> : <Maximize2 />}
        onClick={() => switchMode(full ? 'side' : 'full')}
      />
      <IconButton
        size={compact ? 'sm' : 'md'}
        label={t('Close preview')}
        icon={<X />}
        onClick={onClose}
      />
    </>
  )

  return (
    <>
      {compact && !floating ? (
        <AgentMessageRow agent={agent} task={task} className={task ? 'mx-3 mt-3' : 'mt-3 pr-6'}>
          <div ref={anchor} className="max-w-[480px]" />
        </AgentMessageRow>
      ) : (
        <div
          ref={anchor}
          className={compact ? 'absolute right-3 z-20 w-[min(320px,calc(100%-1.5rem))]' : undefined}
          style={compact ? { bottom: room + 12 } : undefined}
        />
      )}
      {createPortal(
        <aside
          data-preview-mode={mode}
          aria-label={title}
          className={clsx(
            'flex min-h-0 min-w-0 flex-col overflow-hidden text-main',
            full ? 'absolute inset-0' : 'relative',
            compact
              ? 'aspect-[8/5] w-full rounded-xl bg-surface-sunken'
              : 'z-30 h-full shrink-0 border-l border-line-control bg-surface',
            compact && (floating ? 'shadow-xl' : 'shadow-sm'),
            !compact && (full ? 'w-full' : 'w-[min(100%,clamp(320px,42%,760px))]'),
          )}
          onKeyDown={(event) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return
            event.stopPropagation()
            if (compact) setMenu(false)
            else switchMode(full ? 'side' : 'compact')
          }}
        >
          {compact ? (
            <div
              ref={controls}
              className="absolute right-1 top-1 z-10 p-1"
              onPointerEnter={(event) => {
                if (event.pointerType === 'mouse') setMenu(true)
              }}
              onPointerLeave={() => {
                if (!controls.current?.contains(document.activeElement)) setMenu(false)
              }}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setMenu(false)
              }}
            >
              {menu ? (
                <div
                  role="group"
                  aria-label={t('Preview controls')}
                  className="flex items-center gap-0.5 rounded-lg border border-line-control bg-surface-raised p-0.5 shadow-md"
                >
                  {actions}
                </div>
              ) : (
                <button
                  type="button"
                  aria-label={t('Preview controls')}
                  className="-m-1 grid size-6 place-items-center rounded-full focus-visible:ring-2 focus-visible:ring-line-focus"
                  onClick={() => {
                    setMenu(true)
                    requestAnimationFrame(() => controls.current?.querySelector('button')?.focus())
                  }}
                >
                  <span className="size-2 rounded-full bg-current text-tertiary shadow-sm ring-1 ring-black/70" />
                </button>
              )}
            </div>
          ) : (
            <div className="titlebar-no-drag flex h-11 shrink-0 items-center gap-1 border-b border-line-control px-2">
              {browser && typeof children === 'function' ? (
                <div ref={setHeader} className="flex min-w-0 flex-1" />
              ) : (
                <span className="mr-auto flex min-w-0 items-center gap-2 rounded-lg bg-state-hover px-2 py-1 text-xs">
                  {browser ? (
                    <Globe className="size-3.5 shrink-0" />
                  ) : (
                    <Monitor className="size-3.5 shrink-0" />
                  )}
                  <span className="truncate">{title}</span>
                </span>
              )}
              {actions}
            </div>
          )}
          <div className="min-h-0 flex-1">
            {typeof children === 'function' ? children(compact, header) : children}
          </div>
          {compact && (
            <div className="pointer-events-none absolute inset-0 rounded-[inherit] ring-1 ring-inset ring-line-control" />
          )}
        </aside>,
        host,
      )}
    </>
  )
}
