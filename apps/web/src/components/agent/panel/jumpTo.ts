import { revealVirtualRow } from './virtualRowNavigation.ts'

/** Scrolls to a chat post or conversation message and flashes it, if it is on screen. */
export function jumpTo(id: string, attempt = 0) {
  const key = CSS.escape(id)
  const target = document.querySelector<HTMLElement>(
    `[data-post-id="${key}"], [data-message-id="${key}"]`,
  )

  if (!target) {
    if (attempt < 8 && revealVirtualRow(document, id))
      requestAnimationFrame(() => jumpTo(id, attempt + 1))

    return
  }
  target.scrollIntoView({ block: 'center', behavior: 'smooth' })
  target.classList.remove('cell-flash')
  requestAnimationFrame(() => target.classList.add('cell-flash'))
}
