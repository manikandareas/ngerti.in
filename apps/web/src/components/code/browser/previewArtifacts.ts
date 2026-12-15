import { useSyncExternalStore } from 'react'
import { t } from '../../../i18n'
import { toast } from '../../ui/toast'
import type { BrowserRegion } from '../../../api/project-browser'

export type PreviewArtifact = { file: File; source: string; position?: string; note: string }
const review = new Map<string, PreviewArtifact>()
const controllers = new Map<string, () => void>()
const protectedTabs = new Map<string, boolean>()
const recording = new Map<string, MediaRecorder>()
const subscribers = new Set<() => void>()
const subscribe = (update: () => void) => {
  subscribers.add(update)

  return () => {
    subscribers.delete(update)
  }
}

export const useBrowserArtifact = (key: string) =>
  useSyncExternalStore(subscribe, () => review.get(key))
export function saveArtifact(key: string, item?: PreviewArtifact) {
  if (item) review.set(key, item)
  else review.delete(key)
  for (const update of subscribers) update()
}
export function trackPreview(key: string, onEnd: () => void) {
  controllers.set(key, onEnd)

  return () => {
    if (controllers.get(key) === onEnd) {
      controllers.delete(key)
      protectedTabs.delete(key)
    }
  }
}
export function trackControl(key: string, shared: boolean) {
  protectedTabs.set(key, shared)
}
export function previewNeedsConfirmation(key: string) {
  return protectedTabs.get(key) || recording.has(key) || review.has(key)
}
export function endPreview(key: string) {
  controllers.get(key)?.()
  recording.delete(key)
  saveArtifact(key)
}
const onBeforeUnload = (event: BeforeUnloadEvent) => {
  if (review.size || recording.size) {
    event.preventDefault()
    event.returnValue = true
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', onBeforeUnload)
  import.meta.hot?.dispose(() => window.removeEventListener('beforeunload', onBeforeUnload))
}
export function screenshot(
  key: string,
  canvas: HTMLCanvasElement,
  source: string,
  selected?: BrowserRegion,
  tag?: string,
) {
  if (!source || !canvas.width || !canvas.height || review.has(key) || recording.has(key)) return
  const copy = document.createElement('canvas')

  copy.width = canvas.width
  copy.height = canvas.height
  const drawing = copy.getContext('2d')!

  drawing.drawImage(canvas, 0, 0)
  let position = ''

  if (selected) {
    const x = Math.max(0, Math.round(selected.x)),
      y = Math.max(0, Math.round(selected.y))
    const width = Math.min(copy.width - x, Math.round(selected.width + Math.min(0, selected.x)))
    const height = Math.min(copy.height - y, Math.round(selected.height + Math.min(0, selected.y)))

    if (width < 2 || height < 2) return
    drawing.strokeStyle = '#fff'
    drawing.lineWidth = 6
    drawing.strokeRect(x, y, width, height)
    drawing.lineWidth = 3
    drawing.strokeStyle = '#ed4942'
    drawing.strokeRect(x, y, width, height)
    position =
      (tag ? '‹' + tag + '› · ' : '') +
      String(x) +
      ', ' +
      String(y) +
      ' · ' +
      String(width) +
      ' × ' +
      String(height) +
      ' px'
  }
  const owner = controllers.get(key)

  copy.toBlob((blob) => {
    if (!owner || owner !== controllers.get(key)) return
    if (!blob) return toast.error(t('Could not capture the preview.'))
    if (!review.has(key) && !recording.has(key))
      saveArtifact(key, {
        file: new File([blob], 'preview-' + String(Date.now()) + '.png', { type: blob.type }),
        source,
        position,
        note: '',
      })
  }, 'image/png')
}

function recordingFormat() {
  if (
    typeof document === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    typeof MediaRecorder.isTypeSupported !== 'function' ||
    typeof HTMLCanvasElement.prototype.captureStream !== 'function'
  )
    return

  const player = document.createElement('video')

  return ['video/mp4', 'video/webm;codecs=vp8', 'video/webm'].find(
    (mime) => MediaRecorder.isTypeSupported(mime) && player.canPlayType(mime),
  )
}

let cachedFormat: string | undefined
let formatChecked = false

function getRecordingFormat() {
  if (!formatChecked) {
    formatChecked = true
    cachedFormat = recordingFormat()
  }

  return cachedFormat
}

export function isRecordingAvailable() {
  return Boolean(getRecordingFormat())
}

export function recordPreview(
  key: string,
  canvas: HTMLCanvasElement,
  source: string,
  onStop: () => void,
) {
  const format = getRecordingFormat()

  if (!format || recording.has(key) || review.has(key) || !source) return
  let stream: MediaStream | undefined
  let ticker: ReturnType<typeof setInterval> | undefined
  const dispose = () => {
    clearInterval(ticker)
    stream?.getTracks().forEach((track) => track.stop())
  }

  try {
    // The visible canvas yields no encodable frames, and a still page never repaints it;
    // record a fixed-size copy and request each frame.
    const mirror = document.createElement('canvas')

    mirror.width = canvas.width
    mirror.height = canvas.height
    const drawing = mirror.getContext('2d')!

    stream = mirror.captureStream(0)
    const [track] = stream.getVideoTracks() as CanvasCaptureMediaStreamTrack[]
    const tick = () => {
      drawing.drawImage(canvas, 0, 0, mirror.width, mirror.height)
      track?.requestFrame()
    }

    tick()
    ticker = setInterval(tick, 125)
    const recorder = new MediaRecorder(stream, {
      mimeType: format,
      videoBitsPerSecond: 1_200_000,
    })
    const chunks: Blob[] = []
    let bytes = 0,
      stopped = false
    const stop = () => {
      if (stopped) return
      stopped = true
      clearTimeout(timer)
      if (recorder.state !== 'inactive') recorder.stop()
      onStop()
    }

    recorder.ondataavailable = (event) => {
      if (event.data.size) {
        chunks.push(event.data)
        bytes += event.data.size
      }
      if (bytes > 20 * 1024 * 1024) stop()
    }
    recorder.onstop = () => {
      stop()
      dispose()
      // A closed preview may already have been reopened with a new recorder.
      if (recording.get(key) !== recorder) return
      recording.delete(key)
      if (!bytes || bytes > 30 * 1024 * 1024)
        return toast.error(t('Could not save this recording.'))
      const mime = format.split(';')[0]
      const file = new File(
        chunks,
        'preview-' + String(Date.now()) + (mime === 'video/mp4' ? '.mp4' : '.webm'),
        { type: mime },
      )

      saveArtifact(key, { file, source, note: '' })
      toast.success(t('Recording stopped. Review it in the original browser tab.'))
    }
    recorder.onerror = stop
    recorder.start(1000)
    recording.set(key, recorder)
    const timer = setTimeout(stop, 120000)

    return stop
  } catch {
    dispose()
    toast.error(t('Recording is unavailable in this window.'))
  }
}
