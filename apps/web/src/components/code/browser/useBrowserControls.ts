import { useEffect, useMemo, useRef, useState } from 'react'
import { t } from '../../../i18n'
import { toast } from '../../ui/toast'
import { useProjectBrowser } from './useProjectBrowser'
import { useBrowserArtifact } from './previewArtifacts'
import type { BrowserTarget } from './useProjectBrowser'

const viewports = {
  desktop: [1280, 800],
  phone: [390, 844],
  tablet: [820, 1180],
  laptop: [1440, 900],
} as const

function normalize(input: string) {
  try {
    const value = input.trim()
    const url = new URL(
      value.includes('://')
        ? value
        : /^(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(value)
          ? 'http://' + value
          : 'https://' + value,
    )

    return url.href.length <= 4096 &&
      !url.username &&
      !url.password &&
      ['http:', 'https:'].includes(url.protocol)
      ? url
      : undefined
  } catch {
    return
  }
}
export function useBrowserControls(target: BrowserTarget) {
  const [view, viewport] = useState<keyof typeof viewports>('desktop')
  const [rotate, turn] = useState(false)
  const [zoom, scale] = useState(0)
  const [dark, theme] = useState(false)
  const [more, expand] = useState<'settings' | 'find' | 'history'>()
  const [term, find] = useState('')
  const [tool, pick] = useState<'pointer' | 'pick' | 'region'>('pointer')
  const [confirm, ask] = useState<'agent' | 'profile'>()
  const addressRef = useRef<HTMLInputElement>(null)
  const size = useMemo(() => {
    const [w, h] = viewports[view]

    return {
      width: rotate ? h : w,
      height: rotate ? w : h,
      dark,
      mobile: view === 'phone' || view === 'tablet',
    }
  }, [view, rotate, dark])
  const browser = useProjectBrowser(target, size)
  const { agent, frame, send, address, canvas, recording, stopRecording, state } = browser
  const artifact = useBrowserArtifact(target.scope)
  const ready = state === 'ready'
  const online = ready && !!frame?.url && !frame.sensitive
  const human = ready && !agent
  const live = human && online
  const canCapture = live && !recording && !artifact
  const url = normalize(address)
  const findText = (previous = false) => {
    if (term.trim()) send({ type: 'find', query: term, previous })
  }
  const toggle = (value: typeof more) => expand(more === value ? undefined : value)
  const navigate = () => {
    if (!url) return toast.error(t('Enter an HTTP or HTTPS address without credentials.'))
    if (!human) return
    stopRecording()
    expand(undefined)
    send({ type: 'navigate', url: url.href })
    canvas.current?.focus({ preventScroll: true })
  }

  useEffect(() => {
    if (!target.active) return
    const shortcuts = (event: KeyboardEvent) => {
      if (
        event.isComposing ||
        event.defaultPrevented ||
        (!event.metaKey && !event.ctrlKey) ||
        event.shiftKey ||
        event.altKey ||
        document.querySelector('[aria-modal="true"]')
      )
        return
      const key = event.key.toLowerCase()

      if (
        key === 'f' &&
        addressRef.current?.closest('[data-code-browser]')?.contains(event.target as Node)
      ) {
        event.preventDefault()
        event.stopImmediatePropagation()
        expand('find')
        requestAnimationFrame(() =>
          addressRef.current
            ?.closest('[data-code-browser]')
            ?.querySelector<HTMLInputElement>('[data-find]')
            ?.select(),
        )
      }
    }

    window.addEventListener('keydown', shortcuts, true)

    return () => window.removeEventListener('keydown', shortcuts, true)
  }, [target.active])

  return {
    browser,
    viewports,
    view,
    viewport,
    rotate,
    turn,
    zoom,
    scale,
    dark,
    theme,
    more,
    expand,
    term,
    find,
    tool,
    pick,
    confirm,
    ask,
    addressRef,
    artifact,
    ready,
    online,
    human,
    live,
    canCapture,
    url,
    findText,
    toggle,
    navigate,
  }
}
