import { useEffect, useRef, useState } from 'react'

import { isMac } from '../../../lib/platform'
import { workspaceDesktopBridge } from '../../../workspace-oauth'

import type { RefObject } from 'react'

export function useVideoViewport(video: RefObject<HTMLVideoElement | null>) {
  const slot = useRef<HTMLSpanElement>(null)
  const root = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  const [full, setFull] = useState(false)

  useEffect(() => {
    const el = slot.current

    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true)

      return
    }
    // Keep a short grace period when scrolling past the viewport edge.
    let release: ReturnType<typeof setTimeout> | undefined
    const observer = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(release)
        if (entry.isIntersecting) setVisible(true)
        else release = setTimeout(() => setVisible(false), 1200)
      },
      { rootMargin: '800px' },
    )

    observer.observe(el)

    return () => {
      clearTimeout(release)
      observer.disconnect()
    }
  }, [])

  useEffect(() => {
    const player = root.current

    if (!player) return
    const sync = () => {
      const open = Boolean(player.popover && player.matches(':popover-open'))

      if (player.popover && !open) player.removeAttribute('popover')
      setFull(open || document.fullscreenElement === player)
    }

    player.addEventListener('toggle', sync)
    player.addEventListener('fullscreenchange', sync)

    return () => {
      player.removeEventListener('toggle', sync)
      player.removeEventListener('fullscreenchange', sync)
    }
  }, [])

  const fullscreen = () => {
    const player = root.current

    if (!player) return
    if (document.fullscreenElement === player) {
      void document.exitFullscreen()

      return
    }
    if (player.popover) {
      player.hidePopover()

      return
    }
    // WKWebView may deny fullscreen. Promote the same player to the top layer
    // so decoding, playback position and audio stay on one media element.
    const maximize = () => {
      if (!player.isConnected || player.popover) return
      if (typeof player.showPopover !== 'function') {
        const media: (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null =
          video.current

        media?.webkitEnterFullscreen?.()

        return
      }
      player.popover = 'auto'
      player.showPopover()
      setFull(true)
    }

    // Keep the WKWebView and its video layer in the same window. Native
    // fullscreen can allocate a second window-sized backing store on macOS.
    if (isMac && workspaceDesktopBridge() && typeof player.showPopover === 'function') maximize()
    else if (document.fullscreenEnabled && player.requestFullscreen)
      void player.requestFullscreen().catch(maximize)
    else maximize()
  }

  return { slot, root, visible, setVisible, full, fullscreen }
}
