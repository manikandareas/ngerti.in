import { useEffect, useId, useRef, useState } from 'react'

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'

function focusables(root: Element): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.tabIndex >= 0 && el.checkVisibility() && !el.closest('[inert]'),
  )
}

/** Without a child's autoFocus, the first control in the body (not the header's ✕). */
export function focusIntoModal(panel: HTMLElement, body: HTMLElement | null, firstControl = true) {
  if (panel.contains(document.activeElement)) return
  const target = firstControl
    ? ((body && focusables(body).at(0)) ?? focusables(panel).at(0) ?? panel)
    : panel

  target.focus({ preventScroll: true })
}

/** Tab / ⇧Tab wrap inside the modal, so focus never reaches the page behind it. */
export function trapTab(event: KeyboardEvent, panel: HTMLElement) {
  const active = document.activeElement

  if (event.key !== 'Tab' || event.defaultPrevented || !active || !panel.contains(active)) return
  const items = focusables(panel)
  const first = items.at(0)
  const last = items.at(-1)

  if (!first || !last) {
    event.preventDefault()

    return
  }
  if (event.shiftKey && (active === first || active === panel)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus()
  }
}

/**
 * Keeps focus inside an open modal and hands it back when it closes or
 * unmounts. What had focus is read as `open` flips, before a child's autoFocus.
 */
export function useModalFocus(open: boolean, firstControl = true) {
  const panelRef = useRef<HTMLDivElement | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const titleId = useId()
  const [wasOpen, setWasOpen] = useState(open)
  const [returnTo, setReturnTo] = useState<Element | null>(() =>
    open ? document.activeElement : null,
  )

  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setReturnTo(document.activeElement)
  }

  useEffect(() => {
    const panel = panelRef.current

    if (!open || !panel) return
    const frame = requestAnimationFrame(() => focusIntoModal(panel, bodyRef.current, firstControl))
    const onTab = (event: KeyboardEvent) => trapTab(event, panel)

    document.addEventListener('keydown', onTab)

    // Runs on close and on unmount alike: many callers mount `<Modal open>`
    // conditionally and never flip `open`. A detached panel leaves focus on body.
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', onTab)
      const active = document.activeElement
      const lost = !active || active === document.body || panel.contains(active)

      if (lost && returnTo instanceof HTMLElement && returnTo.isConnected) {
        returnTo.focus({ preventScroll: true })
      }
    }
  }, [open, returnTo, firstControl])

  return { panelRef, bodyRef, titleId }
}

export function useModalEscape(
  open: boolean,
  onClose: () => void,
  panelRef: { current: HTMLElement | null },
) {
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      // A modal opened over this one (a bind dialog or a confirm over
      // Connectors) takes Escape for itself; only the topmost layer closes.
      // Toasts are non-modal alert dialogs and do not count.
      const dialogs = document.querySelectorAll(
        '[role="dialog"][aria-modal="true"], [role="alertdialog"]:not([aria-modal="false"])',
      )
      const topmost = dialogs.item(dialogs.length - 1) as Element | null

      if (topmost && panelRef.current && topmost !== panelRef.current) return
      onClose()
    }
    document.addEventListener('keydown', onKey)

    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose, panelRef])
}
