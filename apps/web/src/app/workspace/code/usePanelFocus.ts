import { useLayoutEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { focusAtEnd } from '../../../components/agent/panel/composerSerialize'
import { useCodeHost } from './CodeContext'
import type { PanelState } from './codeTabs'

export function usePanelFocus(input: {
  root: RefObject<HTMLDivElement | null>
  sessionId: string
  active: boolean
  launcher: boolean
  panel: PanelState
}) {
  const { root, sessionId, active, launcher, panel } = input
  const code = useCodeHost()
  const frame = useRef(0)
  const returnTo = useRef<HTMLElement | null>(null)
  const requested = useRef<{ file: boolean; target?: string } | null>(null)

  useLayoutEffect(() => () => cancelAnimationFrame(frame.current), [active, sessionId])
  const composer = () => {
    if (code?.editor?.current?.sessionId === sessionId) return code.editor.current.element

    return (
      root.current?.parentElement?.querySelector<HTMLElement>(
        '[data-code-chat] [data-chat-composer] [role=textbox][contenteditable]',
      ) ?? undefined
    )
  }
  const focusComposer = () => {
    const box = composer()
    const editor = code?.editor?.current

    if (!box || !box.isConnected || box.closest('[inert],[hidden]')) return
    if (editor?.sessionId === sessionId) editor.restoreFocus()
    else focusAtEnd(box)
  }
  const focusChat = () => {
    const target = returnTo.current

    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      const box = composer()

      if (
        target &&
        target !== document.body &&
        target.checkVisibility() &&
        !target.closest('[inert],[hidden]') &&
        target !== box
      )
        target.focus({ preventScroll: true })
      else focusComposer()
    })
  }
  const remember = () => {
    if (!panel.visible && document.activeElement instanceof HTMLElement)
      returnTo.current = document.activeElement
  }

  const requestToolFocus = (file = false, target?: string) => {
    cancelAnimationFrame(frame.current)
    requested.current = { file, target }
  }

  // Applying focus in the next animation frame can target the previous tab.
  // Wait for the view change, and leave automatic openings and restores alone.
  useLayoutEffect(() => {
    const request = requested.current

    if (!request) return
    if (active && request.target && request.target !== panel.active) return
    requested.current = null
    if (!active || !panel.visible || launcher) return
    const list = root.current
    const editor = request.file
      ? list?.querySelector<HTMLElement>('[data-code-active] textarea')
      : undefined
    const target =
      editor ??
      list?.querySelector<HTMLElement>('[data-code-active] [data-code-search]') ??
      list?.querySelector<HTMLElement>('[role=tab][aria-selected=true]')

    target?.focus({ preventScroll: true })
  }, [root, active, launcher, panel])

  return { composer, focusComposer, focusChat, remember, requestToolFocus }
}
