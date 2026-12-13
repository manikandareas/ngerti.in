import { isPageVisible, subscribePageVisibility } from './page-visibility'

type Frame = (now: number, reducedMotion: boolean) => void
type Entry = { element: Element; frame: Frame; visible: boolean }
const entries = new Set<Entry>()
let observer: IntersectionObserver | undefined
let modalObserver: MutationObserver | undefined
let modal: Element | undefined
let media: MediaQueryList | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let unsubscribeVisibility: (() => void) | undefined

function canDraw(entry: Entry) {
  return isPageVisible() && entry.visible && (!modal || modal.contains(entry.element))
}

function schedule() {
  if (timer !== undefined || media?.matches || ![...entries].some(canDraw)) return
  timer = setTimeout(() => {
    timer = undefined
    const now = performance.now()

    for (const entry of entries) if (canDraw(entry)) entry.frame(now, false)
    schedule()
  }, 1000 / 12)
}

function refresh() {
  if (timer !== undefined) clearTimeout(timer)
  timer = undefined
  for (const entry of entries)
    if (canDraw(entry)) entry.frame(performance.now(), media?.matches ?? false)
  schedule()
}

function refreshModal() {
  const dialogs = document.querySelectorAll(
    '[role="dialog"][aria-modal="true"], [role="dialog"][data-state="open"], [role="alertdialog"]:not([aria-modal="false"])',
  )
  const next = dialogs[dialogs.length - 1]

  if (next === modal) return
  modal = next
  refresh()
}

/** One 12 fps clock, suspended offscreen, behind dialogs and in hidden desktop windows. */
export function subscribeAvatarFrame(element: Element, frame: Frame): () => void {
  if (!entries.size) {
    media = matchMedia('(prefers-reduced-motion: reduce)')
    media.addEventListener('change', refresh)
    unsubscribeVisibility = subscribePageVisibility(refresh)
    modalObserver = new MutationObserver(refreshModal)
    modalObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-state', 'aria-modal'],
    })
    refreshModal()
    if (typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver((changes) => {
        for (const change of changes)
          for (const entry of entries)
            if (entry.element === change.target) entry.visible = change.isIntersecting
        refresh()
      })
    }
  }
  const entry = { element, frame, visible: !observer }

  entries.add(entry)
  observer?.observe(element)
  if (entry.visible && canDraw(entry)) frame(performance.now(), media?.matches ?? false)
  schedule()

  return () => {
    observer?.unobserve(element)
    entries.delete(entry)
    if (!entries.size) {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      observer?.disconnect()
      observer = undefined
      modalObserver?.disconnect()
      modalObserver = undefined
      modal = undefined
      media?.removeEventListener('change', refresh)
      unsubscribeVisibility?.()
      unsubscribeVisibility = undefined
      media = undefined
    }
  }
}
