import { useState, useCallback, useEffect, useRef } from 'react'
import { t } from '../../../i18n'
import { openSocket, send as transmit } from '../../../workspace-stream-socket'
import type { BrowserFrame, BrowserInput, BrowserOutput } from '../../../api/project-browser'
import type { Props } from './LiveBrowser'
export function useLiveBrowser({
  teamId,
  sessionId,
  streamId,
  tab,
  control,
  label,
  choose,
  compact,
}: Pick<Props, 'teamId' | 'sessionId' | 'streamId' | 'compact'> & {
  control: (agent: boolean) => void
  label: (id: number, url: string) => void
  tab: number
  choose: (tab?: number) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const cursor = useRef<HTMLDivElement>(null)
  const channel = useRef<WebSocket | null>(null)
  const [frame, update] = useState<BrowserFrame>()

  useEffect(() => {
    if (frame) label(tab, frame.url)
  }, [frame, tab, label])
  const [status, report] = useState(t('Connecting…'))

  const [retry, reconnect] = useState(0)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    let inView = false
    const sync = () => setVisible(inView && !document.hidden)
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      sync()
    })

    observer.observe(canvas.current!)
    document.addEventListener('visibilitychange', sync)

    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])
  const small = useRef(compact)
  const wake = useRef<() => void>(() => undefined)

  useEffect(() => {
    small.current = compact
    wake.current()
  }, [compact])
  // Trackpads can emit many wheel events between paints. Combine their distances
  // before crossing the authenticated device tunnel.
  const wheel = useRef<Extract<BrowserInput, { type: 'scroll' }> | undefined>(undefined)
  const wheelTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const flushWheel = useCallback(() => {
    clearTimeout(wheelTimer.current)
    const input = wheel.current

    wheel.current = undefined
    if (input && channel.current) {
      transmit(channel.current, JSON.stringify(input))
      wake.current()
    }
  }, [])
  const send = useCallback(
    (input: BrowserInput) => {
      const ws = channel.current

      if (!ws || ws.readyState !== WebSocket.OPEN) return false
      if (input.type === 'scroll') {
        const previous = wheel.current

        if (!previous) wheelTimer.current = setTimeout(flushWheel, 45)
        const clamp = (n: number) => Math.min(8000, Math.max(-8000, n))

        wheel.current = {
          ...input,
          dx: clamp(input.dx + (previous?.dx ?? 0)),
          dy: clamp(input.dy + (previous?.dy ?? 0)),
        }

        return true
      }
      if (input.type !== 'hover') flushWheel()
      transmit(ws, JSON.stringify(input))
      if (input.type !== 'hover') wake.current()

      return true
    },
    [flushWheel],
  )

  useEffect(() => {
    if (!visible) return
    const ws = openSocket(
      encodeURIComponent(teamId) +
        '/agent-browser/' +
        encodeURIComponent(sessionId) +
        '?' +
        new URLSearchParams({ stream: streamId, tab: String(tab) }).toString(),
    )

    channel.current = ws
    let lastInteraction = performance.now()
    let stopped = false,
      ready = false,
      pending = false,
      waking = false,
      quiet = 0
    let timer: ReturnType<typeof setTimeout>,
      fade: ReturnType<typeof setTimeout>,
      retryTimer: ReturnType<typeof setTimeout>
    const clear = () => {
      const c = canvas.current

      c?.getContext('2d')?.clearRect(0, 0, c.width, c.height)
      if (cursor.current) cursor.current.style.opacity = '0'
    }

    // One credit per completed decode. Nothing queues behind a slow renderer.
    function capture() {
      waking = false
      if (stopped || !ready || pending || document.hidden) return
      pending = true
      transmit(ws, '{"type":"capture"}')
      // A lost response should not tear down a healthy authenticated stream.
      // The host coalesces duplicate capture requests while a frame is pending.
      timer = setTimeout(() => {
        if (stopped || !pending || !ready) return
        transmit(ws, '{"type":"capture"}')
        timer = setTimeout(() => ws.close(4000), 4000)
      }, 2000)
    }
    wake.current = () => {
      lastInteraction = performance.now()
      quiet = 0
      if (!pending && ready && !waking) {
        waking = true
        clearTimeout(timer)
        timer = setTimeout(capture, 35)
      }
    }
    function done() {
      pending = false
      clearTimeout(timer)
      // A blinking caret or looping animation must not keep the capture loop hot.
      const idle = performance.now() - lastInteraction > 3000

      if (!stopped)
        timer = setTimeout(
          capture,
          idle || quiet >= 6 ? 1100 : quiet >= 3 ? 240 : small.current ? 95 : 45,
        )
    }
    ws.onmessage = (event) => {
      if (stopped) return
      const data = JSON.parse(event.data) as BrowserOutput

      if (data.type === 'ready') {
        ready = true
        capture()

        return
      }
      if (data.type === 'pointer') {
        const node = cursor.current

        if (!node) return
        node.style.transform = `translate3d(${(data.x / 1440) * 100}%,${(data.y / 900) * 100}%,0)`
        node.style.opacity = '1'
        if (data.click && !matchMedia('(prefers-reduced-motion: reduce)').matches)
          node.firstElementChild?.animate(
            [
              { transform: 'scale(.3)', opacity: 1 },
              { transform: 'scale(2)', opacity: 0 },
            ],
            { duration: 340 },
          )
        clearTimeout(fade)
        fade = setTimeout(() => {
          node.style.opacity = '0.35'
        }, 700)
        wake.current()

        return
      }
      if (data.type === 'activity') {
        wake.current()

        return
      }
      if (data.type === 'retry') {
        quiet = Math.max(3, quiet + 1)
        done()

        return
      }
      if (data.type === 'error') {
        report(data.message)

        return
      }
      if (data.type === 'control') {
        if (!data.agent) {
          clearTimeout(fade)
          if (cursor.current) cursor.current.style.opacity = '0'
        }
        control(data.agent)
        choose(data.agent ? undefined : tab)
        wake.current()

        return
      }
      if (data.type !== 'frame') return
      clearTimeout(timer)
      const { image, ...info } = data

      control(data.agent)
      update((old) =>
        old &&
        old.url === info.url &&
        old.recording === info.recording &&
        old.sensitive === info.sensitive &&
        old.back === info.back &&
        old.forward === info.forward
          ? old
          : info,
      )
      if (data.sensitive) {
        clearTimeout(fade)
        clear()
        report(t('Private page'))
        quiet = 6
        done()

        return
      }
      if (!image) {
        report('')
        quiet++
        done()

        return
      }
      quiet = 0
      const picture = new Image()

      picture.onload = () => {
        if (stopped || !ready) return
        const c = canvas.current

        if (c && picture.width <= 4096 && picture.height <= 4096) {
          if (c.width !== picture.width) c.width = picture.width
          if (c.height !== picture.height) c.height = picture.height
          c.getContext('2d')?.drawImage(picture, 0, 0)
          report('')
        }
        done()
      }
      picture.onerror = () => ws.close(4000)
      picture.src = 'data:image/jpeg;base64,' + image
    }
    ws.onclose = (event) => {
      if (stopped) return
      ready = false
      clearTimeout(timer)
      if (event.code === 1008 || event.code === 4400) {
        clear()
        report(t('Access changed'))

        return
      }
      report(t('Reconnecting…'))
      retryTimer = setTimeout(
        () => reconnect((n) => n + 1),
        Math.min(10000, 800 * 2 ** Math.min(retry, 4)),
      )
    }

    return () => {
      stopped = true
      clearTimeout(fade)
      clearTimeout(timer)
      clearTimeout(retryTimer)
      clearTimeout(wheelTimer.current)
      wheel.current = undefined
      wake.current = () => undefined
      channel.current = null
      ws.close()
    }
  }, [teamId, sessionId, streamId, tab, retry, visible, choose, control])

  return { canvas, cursor, frame, status, visible, send }
}
