import { clsx } from 'clsx'
import { PanelRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { t } from '../../i18n'
import { comboText } from '../../lib/platform'

import { cycleFocusRegion, moveFocusWithDock } from './dockFocus'
import { usePageWindow } from './pageWindow'
import { WorkspaceMainPane } from './WorkspaceMainPane'
import { useWorkspacePane } from './WorkspacePaneContext'
import { WorkspaceTabStrip } from './WorkspaceTabStrip'

import type { PointerEvent } from 'react'
import type { WorkspaceController } from './useWorkspaceController'
import type { UserInfo } from '../../types'

/** The column beside the chat, or beside the management page shown in the chat's place. */
export function WorkspaceDockPanels({ ws, user }: { ws: WorkspaceController; user: UserInfo }) {
  const {
    dockOpen,
    workspaceActions,
    workspaceDockExpanded,
    setWorkspaceDockExpanded,
    scope,
    stableOpenNgertiinLinkFromChat,
  } = ws
  const dockRef = useRef<HTMLElement | null>(null)
  const [widthVw, setWidthVw] = useState(() => {
    const stored = Number(localStorage.getItem('ngertiin.workspaceDockWidthVw'))

    return Number.isFinite(stored) && stored > 0 ? Math.min(60, Math.max(24, stored)) : 42
  })
  const [dragging, setDragging] = useState(false)
  const resize = useRef<{
    pointer: number
    right: number
    width: number
    next: number
    frame: number
  } | null>(null)

  const startResize = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || resize.current) return
    const bounds = dockRef.current?.parentElement?.getBoundingClientRect()

    if (!bounds?.width) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    resize.current = {
      pointer: event.pointerId,
      right: bounds.right,
      width: bounds.width,
      next: widthVw,
      frame: 0,
    }
    setDragging(true)
  }
  const moveResize = (event: PointerEvent<HTMLDivElement>) => {
    const drag = resize.current

    if (!drag || drag.pointer !== event.pointerId) return
    drag.next = Math.min(60, Math.max(24, ((drag.right - event.clientX) / drag.width) * 100))
    if (drag.frame) return
    drag.frame = requestAnimationFrame(() => {
      drag.frame = 0
      setWidthVw(drag.next)
    })
  }
  const finishResize = (event: PointerEvent<HTMLDivElement>) => {
    const drag = resize.current

    if (!drag || drag.pointer !== event.pointerId) return
    if (drag.frame) cancelAnimationFrame(drag.frame)
    resize.current = null
    setWidthVw(drag.next)
    setDragging(false)
  }

  useEffect(() => {
    if (dockOpen && !workspaceDockExpanded) return
    if (resize.current?.frame) cancelAnimationFrame(resize.current.frame)
    resize.current = null
    setDragging(false)
  }, [dockOpen, workspaceDockExpanded])
  useEffect(
    () => () => {
      if (resize.current?.frame) cancelAnimationFrame(resize.current.frame)
    },
    [],
  )

  useEffect(() => {
    if (!dragging) localStorage.setItem('ngertiin.workspaceDockWidthVw', String(widthVw))
  }, [dragging, widthVw])

  usePageWindow(stableOpenNgertiinLinkFromChat, dockOpen, setWorkspaceDockExpanded)

  useEffect(() => {
    if (!dockOpen) setWorkspaceDockExpanded(false)
  }, [dockOpen, setWorkspaceDockExpanded])

  // ⌘J opens or closes the dock, taking the caret along. ⇧⌘↩ expands or
  // restores it; from closed it opens straight to expanded.
  const paneActive = useWorkspacePane()?.active ?? true
  const dockKeysLive = paneActive && Boolean(scope?.teamId)

  useEffect(() => {
    if (!dockKeysLive || typeof window.api.onAppShortcut !== 'function') return

    return window.api.onAppShortcut((action) => {
      if (action === 'focus-next-region' || action === 'focus-previous-region') {
        // Not behind Settings or a takeover, the gate the chat's own keys use.
        if (ws.chatShortcutsLive) {
          cycleFocusRegion(dockRef.current, dockOpen, action === 'focus-next-region' ? 1 : -1)
        }

        return
      }
      if (action === 'toggle-dock') {
        // Focus the still-visible chat before the closing dock becomes inert.
        if (dockOpen) moveFocusWithDock(dockRef.current, false)
        workspaceActions.toggleDock()
        window.requestAnimationFrame(() => moveFocusWithDock(dockRef.current, !dockOpen))

        return
      }
      if (action !== 'toggle-dock-expanded') return
      if (dockOpen) {
        setWorkspaceDockExpanded((expanded) => !expanded)

        return
      }
      workspaceActions.setDockOpen(true)
      setWorkspaceDockExpanded(true)
    })
  }, [dockKeysLive, dockOpen, workspaceActions, setWorkspaceDockExpanded, ws.chatShortcutsLive])

  // Reserve the final space once. The dock fades independently of the chat's
  // layout, so neither the transcript nor a page is resized on every frame.
  const dockWidth = workspaceDockExpanded ? '100%' : `${String(widthVw)}cqw`

  return (
    <>
      {scope?.teamId && (
        <div aria-hidden className="shrink-0" style={{ width: dockOpen ? dockWidth : 0 }} />
      )}
      {scope?.teamId && (
        <aside
          data-workspace-focus-surface="tab"
          data-dock-open={dockOpen}
          ref={dockRef}
          inert={!dockOpen}
          style={{ width: dockWidth }}
          className={clsx(
            'absolute inset-y-0 right-0 z-10 flex min-h-0 flex-col overflow-hidden',
            'transition-opacity duration-150 ease-out motion-reduce:transition-none',
            !dockOpen && 'pointer-events-none opacity-0',
          )}
        >
          {dockOpen && !workspaceDockExpanded && (
            <div
              onPointerDown={startResize}
              onPointerMove={moveResize}
              onPointerUp={finishResize}
              onPointerCancel={finishResize}
              onLostPointerCapture={finishResize}
              className="group absolute bottom-0 left-0 top-0 z-20 w-2 cursor-col-resize touch-none select-none"
            >
              <div
                className={clsx(
                  'h-full w-1 transition-colors',
                  dragging ? 'bg-action-primary/30' : 'group-hover:bg-state-hover',
                )}
              />
            </div>
          )}
          <div
            className={clsx(
              'workspace-content-surface flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden',
              !workspaceDockExpanded && 'workspace-content-surface--trailing',
            )}
          >
            <WorkspaceTabStrip ws={ws} userId={user.id} />
            <WorkspaceMainPane ws={ws} user={user} />
          </div>
        </aside>
      )}
      {scope?.teamId && (
        <button
          type="button"
          onClick={() => workspaceActions.toggleDock()}
          className={clsx(
            'workspace-dock-toggle titlebar-no-drag flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-state-hover hover:text-main',
            dockOpen ? 'bg-state-selected text-main' : 'text-secondary',
          )}
          title={`${dockOpen ? t('Close workspace panel') : t('Open workspace panel')} (${comboText('mod+j')})`}
          aria-label={dockOpen ? t('Close workspace panel') : t('Open workspace panel')}
          aria-pressed={dockOpen}
        >
          <PanelRight className="h-4 w-4" strokeWidth={1.7} />
        </button>
      )}
    </>
  )
}
