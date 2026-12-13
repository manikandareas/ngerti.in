import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { openProjectBrowser } from '../../../workspace-runtime-streams'
import { t } from '../../../i18n'
import { toast } from '../../ui/toast'
import { screenshot, recordPreview, trackControl, trackPreview } from './previewArtifacts'
import type {
  BrowserFrame,
  BrowserInput,
  BrowserOutput,
  BrowserSize,
} from '../../../api/project-browser'
import type { WorkspaceBinding } from '../../../api/workspace-binding'

export type BrowserTarget = {
  teamId: string
  sessionId: string
  tab: string
  profile: 'task' | 'private'
  binding: WorkspaceBinding
  scope: string
  active: boolean
  initial?: string
}
export function useProjectBrowser(
  { teamId, sessionId, tab, profile, binding, scope, active, initial }: BrowserTarget,
  size: BrowserSize,
) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stop = useRef<(() => void) | undefined>(undefined)
  const [recording, record] = useState(false)
  const stopRecording = () => stop.current?.()
  const startRecording = (source: string) => {
    if (!canvas.current || stop.current) return false
    const done = recordPreview(scope, canvas.current, source, () => {
      record(false)
      stop.current = undefined
    })

    if (!done) return false
    stop.current = done
    record(true)

    return true
  }
  const [generation, retry] = useState(0)
  const [paused, pause] = useState(false)
  const [state, setState] = useState<
    'connecting' | 'offline' | 'ready' | 'unsupported' | 'revoked'
  >('connecting')
  const [frame, setFrame] = useState<BrowserFrame>()
  const [agent, control] = useState(false)
  const [address, setAddress] = useState(initial ?? '')
  const [shown, show] = useState(!document.hidden)
  const initialAddress = useRef(initial)
  const socket = useRef<WebSocket | null>(null)
  const latestSize = useRef(size)
  const send = useCallback((input: BrowserInput) => {
    const ws = socket.current

    if (!ws || ws.readyState !== WebSocket.OPEN) return false
    if (ws.bufferedAmount > 256 * 1024) {
      ws.close(4000)

      return false
    }
    ws.send(JSON.stringify(input))

    return true
  }, [])

  useLayoutEffect(() => {
    latestSize.current = size
    if (socket.current?.readyState === WebSocket.OPEN) send({ type: 'resize', ...size })
  }, [size, send])
  useEffect(() => {
    const change = () => show(!document.hidden)

    document.addEventListener('visibilitychange', change)

    return () => document.removeEventListener('visibilitychange', change)
  }, [])
  useEffect(() => {
    if (!active || !shown || paused) return
    const ws = openProjectBrowser(teamId, sessionId, binding, tab, profile)

    socket.current = ws
    let ended = false,
      latest = '',
      imageId = 0,
      changedAt = 0
    let last = Date.now(),
      poll: ReturnType<typeof setInterval> | undefined
    const wipe = () => {
      imageId++
      const node = canvas.current

      node?.getContext('2d')?.clearRect(0, 0, node.width, node.height)
    }
    const share = (value: boolean) => {
      if (value) stop.current?.()
      control(value)
      trackControl(scope, value)
    }
    const end = (explicit = false) => {
      if (ended) return
      ended = true
      clearInterval(poll)
      stop.current?.()
      wipe()
      setState('connecting')
      setFrame(undefined)
      control(false)
      send({ type: explicit ? 'end' : 'detach' })
      socket.current = null
      ws.close()
    }
    const release = trackPreview(scope, () => end(true))
    const watchdog = setInterval(() => {
      if (!ended && Date.now() - last > 20000) ws.close(4000)
    }, 3000)

    ws.onopen = () => {
      if (ended) return
      setState('connecting')
      share(false)
      setFrame(undefined)
    }
    ws.onmessage = (event) => {
      if (ended || typeof event.data !== 'string') return
      let value: BrowserOutput

      try {
        value = JSON.parse(event.data)
      } catch {
        ws.close(4000)

        return
      }
      last = Date.now()
      if (value.type === 'ready') {
        setState('ready')
        send({ type: 'resize', ...latestSize.current })
        const url = initialAddress.current

        initialAddress.current = undefined
        if (!value.restored && url) send({ type: 'navigate', url })
        poll = setInterval(() => {
          if (!document.hidden && Date.now() - changedAt > 100) send({ type: 'capture' })
        }, 160)

        return
      }
      if (value.type === 'control') {
        share(value.agent)

        return
      }
      if (value.type === 'found') {
        if (!value.found) toast.error(t('No matching text on this page.'))

        return
      }
      if (value.type === 'error') {
        toast.error(value.message)

        return
      }
      if (value.type === 'pick') {
        if (canvas.current && value.url === latest)
          screenshot(scope, canvas.current, latest, value.region, value.tag)

        return
      }
      if (value.type !== 'frame') return
      if (value.sensitive || value.url !== latest) {
        if (latest) stop.current?.()
        wipe()
      }
      if (value.url !== latest) {
        latest = value.url
        setAddress(value.url)
      }
      share(value.agent)
      const { image, ...info } = value
      const update = () =>
        setFrame((prev) =>
          prev &&
          prev.url === info.url &&
          prev.width === info.width &&
          prev.height === info.height &&
          prev.sensitive === info.sensitive &&
          prev.agent === info.agent &&
          prev.back === info.back &&
          prev.forward === info.forward &&
          prev.history.at(-1)?.id === info.history.at(-1)?.id
            ? prev
            : info,
        )

      update()
      if (!image || value.sensitive) return
      const frameId = ++imageId
      const picture = new Image()

      picture.onload = () => {
        const node = canvas.current

        if (
          ended ||
          frameId !== imageId ||
          !node ||
          !picture.width ||
          picture.width > 4096 ||
          picture.height > 4096
        )
          return
        if (node.width !== picture.width) node.width = picture.width
        if (node.height !== picture.height) node.height = picture.height
        node.getContext('2d')?.drawImage(picture, 0, 0)
        changedAt = Date.now()
      }
      picture.src = 'data:image/jpeg;base64,' + image
    }
    ws.onclose = (event) => {
      if (ended) return
      end()
      share(false)
      setFrame(undefined)
      setState(event.code === 4400 ? 'unsupported' : event.code === 1008 ? 'revoked' : 'offline')
    }

    return () => {
      clearInterval(watchdog)
      release()
      end()
    }
  }, [tab, profile, scope, teamId, sessionId, binding, generation, active, shown, paused, send])

  return {
    frame,
    agent,
    recording,
    stopRecording,
    startRecording,
    state: paused ? ('offline' as const) : state,
    address,
    setAddress,
    canvas,
    send,
    reconnect: () => {
      setState('connecting')
      pause(false)
      retry((n) => n + 1)
    },
    disconnect: () => {
      control(false)
      pause(true)
      setFrame(undefined)
    },
  }
}
