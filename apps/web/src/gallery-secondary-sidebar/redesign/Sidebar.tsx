// The redesign's secondary sidebar, shared by the Bot, Group Chat and Task pages: one titlebar
// toggle, and a sheet beside the chat that takes over the workspace panel: its tabs navigate,
// and it resizes as the panel did, up to 40% of the row.
import { clsx } from 'clsx'
import { PanelRight, X } from 'lucide-react'
import { useEffect, useSyncExternalStore } from 'react'

import { Kbd } from '../../components/ui/kbd'
import { Tooltip } from '../../components/ui/tooltip'
import { isChatSummaryShortcut } from '../../lib/chatSummaryShortcut'
import { isMac } from '../../lib/platform'

import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent, ReactNode } from 'react'

import { iconButton } from '../../components/secondary-sidebar/rows'
export { iconButton }

/* The sidebar's own state, shared by every page: the production panels (hidden here) close
   themselves on any press outside them, and sharing their state would close this sidebar with them. */
type State = { open: boolean; width: number }

let state: State = { open: true, width: 400 }
const listeners = new Set<() => void>()

function setState(change: Partial<State>) {
  state = { ...state, ...change }
  for (const listener of listeners) listener()
}
function useSidebarState() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    () => state,
  )
}
const toggleOpen = () => setState({ open: !state.open })

/** The titlebar button that opens and closes the sidebar, drawn as the other pages' toggle. */
export function SidebarToggle() {
  const { open } = useSidebarState()

  // Capture phase: ⌘I reaches this before the production panels' own handlers, which then stand aside.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isChatSummaryShortcut(event, isMac)) return
      event.preventDefault()
      toggleOpen()
    }

    window.addEventListener('keydown', onKeyDown, true)

    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [])

  return (
    <Tooltip
      side="bottom"
      content={
        <span className="flex items-center gap-2">
          {open ? 'Hide sidebar' : 'Show sidebar'}
          <Kbd combo="mod+i" />
        </span>
      }
    >
      <button
        type="button"
        data-summary-toggle
        aria-label="Toggle sidebar"
        aria-pressed={open}
        onClick={toggleOpen}
        className="titlebar-no-drag relative ml-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md text-secondary transition-colors hover:bg-state-hover hover:text-main aria-pressed:bg-state-selected aria-pressed:text-main motion-reduce:transition-none"
      >
        <PanelRight className="size-3.5" strokeWidth={1.7} />
      </button>
    </Tooltip>
  )
}

/**
 * A narrow chat floats its production panel at the page root, out of reach of redesign.css;
 * hide the one floating over the redesign column.
 * shortcut: matched by position, fine for the gallery; drop once the redesign ships.
 */
function hideFloatingPanel(label: string) {
  const hide = () => {
    const column = document.querySelector('.ssr-redesign')?.getBoundingClientRect()

    for (const panel of document.querySelectorAll<HTMLElement>(
      `body > aside[aria-label="${label}"]`,
    ))
      if (column && panel.getBoundingClientRect().left >= column.left) panel.style.display = 'none'
  }
  const observer = new MutationObserver(() => requestAnimationFrame(hide))

  observer.observe(document.body, { childList: true })
  hide()

  return () => observer.disconnect()
}

/** Between 320px and 40% of the row the sidebar shares with the chat. */
function resize(edge: Element, widthIn: (row: DOMRect) => number) {
  const row = edge.closest('aside')?.parentElement?.getBoundingClientRect()

  if (row) setState({ width: Math.round(Math.min(row.width * 0.4, Math.max(320, widthIn(row)))) })
}

const onEdgePointerMove = (event: PointerEvent<HTMLDivElement>) => {
  if (event.currentTarget.hasPointerCapture(event.pointerId))
    resize(event.currentTarget, (row) => row.right - event.clientX)
}
const onEdgeKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  resize(event.currentTarget, () => state.width + (event.key === 'ArrowLeft' ? 24 : -24))
}

/** The sheet's leading edge: drag it, or focus it and use the arrow keys. */
function ResizeEdge({ width }: { width: number }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuenow={width}
      aria-valuemin={320}
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={onEdgePointerMove}
      onKeyDown={onEdgeKeyDown}
      className="group absolute inset-y-0 left-0 z-20 w-2 cursor-col-resize touch-none outline-none"
    >
      <div className="h-full w-1 transition-colors group-hover:bg-state-hover group-focus-visible:bg-line-focus group-active:bg-action-primary/30" />
    </div>
  )
}

/** The sheet beside the chat, standing in for the production panel named `replaces`. */
export function Sidebar<Tab extends string>({
  label,
  replaces,
  tabs,
  tab,
  onSelect,
  children,
}: {
  label: string
  replaces: string
  tabs: readonly Tab[]
  tab: Tab
  onSelect: (tab: Tab) => void
  children: ReactNode
}) {
  const { open, width } = useSidebarState()

  useEffect(() => hideFloatingPanel(replaces), [replaces])

  if (!open) return null

  return (
    <aside
      aria-label={label}
      // The cap holds as the window narrows, not only while dragging.
      style={{ width, maxWidth: '40%' }}
      className="ssr-sidebar workspace-content-surface workspace-content-surface--trailing relative flex shrink-0 flex-col overflow-hidden"
    >
      <ResizeEdge width={width} />
      <nav className="flex h-[42px] shrink-0 items-stretch gap-2 border-b border-line-control px-4">
        <div
          role="tablist"
          aria-label="Sidebar"
          className="flex min-w-0 flex-1 gap-4 overflow-x-auto [scrollbar-width:none]"
        >
          {tabs.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={tab === name}
              onClick={() => onSelect(name)}
              className={clsx(
                '-mb-px shrink-0 border-b-2 border-transparent text-[13px] whitespace-nowrap transition-colors aria-selected:border-current',
                tab === name ? 'font-medium text-main' : 'text-tertiary hover:text-secondary',
              )}
            >
              {name}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label="Close sidebar"
          onClick={toggleOpen}
          className={clsx('self-center', iconButton)}
        >
          <X className="size-4" />
        </button>
      </nav>
      {children}
    </aside>
  )
}
