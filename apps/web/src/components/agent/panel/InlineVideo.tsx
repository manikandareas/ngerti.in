import {
  Download,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { useContext, useEffect, useRef, useState } from 'react'

import { t } from '../../../i18n'

import { ChatMediaContext, usePreviewUrl } from './chatMedia'
import { useVideoViewport } from './useVideoViewport'

const clock = (n: number) =>
  `${String(Math.floor(n / 60))}:${String(Math.floor(n % 60)).padStart(2, '0')}`
const button =
  'grid size-7 shrink-0 place-items-center rounded-md text-white/90 hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-white'

const cancelIdle = (id: ReturnType<typeof setTimeout> | number | undefined) => {
  if (id === undefined) return
  if (typeof cancelIdleCallback === 'function') cancelIdleCallback(id as number)
  else clearTimeout(id)
}
const scheduleIdle = (fn: () => void) =>
  typeof requestIdleCallback === 'function'
    ? requestIdleCallback(fn, { timeout: 250 })
    : setTimeout(fn, 80)

export function InlineVideo({
  url,
  name,
  download,
  onError,
}: {
  url: string
  name: string
  download?: () => void
  onError: () => void
}) {
  const cache = useContext(ChatMediaContext)
  const [ratio, setRatio] = useState(() => cache?.ratios.get(url) ?? 16 / 9)
  const rememberRatio = (width: number, height: number) => {
    if (!width || !height) return
    const next = width / height

    setRatio(next)
    if (cache) {
      if (cache.ratios.size >= 256) cache.ratios.delete(cache.ratios.keys().next().value ?? '')
      cache.ratios.set(url, next)
    }
  }
  const [muted, setMuted] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const { slot, root, visible, setVisible, full, fullscreen } = useVideoViewport(video)
  const [phase, setPhase] = useState<'preview' | 'playing' | 'paused' | 'ended'>('preview')
  const playing = phase === 'playing'
  const showTimeline = playing || phase === 'paused'
  const action = playing ? t('Pause') : t('Play')

  const [time, setTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [rate, setRate] = useState(1)
  const poster = usePreviewUrl(`${url}#poster`, {
    enabled: phase === 'preview',
    poster: true,
  })
  const [requested, setRequested] = useState(false)
  // A cached thumbnail can stand alone until the first playback request.
  const loaded = playing || full || (visible && (requested || !poster))
  const src = usePreviewUrl(url, { enabled: loaded })
  const pendingPlay = useRef(false)
  const captureFrameTimer = useRef<ReturnType<typeof setTimeout> | number | undefined>(undefined)
  const [touch, showTouch] = useState(false)
  const hide = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(
    () => () => {
      clearTimeout(hide.current)
      cancelIdle(captureFrameTimer.current)
    },
    [],
  )
  const [broken, setBroken] = useState(false)

  useEffect(() => {
    // Removing src alone leaves WebKit's previous resource and decoder alive.
    if (!loaded && video.current?.currentSrc) video.current.load()
  }, [loaded])

  useEffect(() => {
    if (!src || !pendingPlay.current || !video.current) return
    pendingPlay.current = false
    void video.current.play().catch(() => {
      if (video.current?.error) onError()
    })
  }, [src, onError])

  const toggle = () => {
    const el = video.current

    if (!el) return
    if (!src) {
      pendingPlay.current = true
      setRequested(true)
      setVisible(true)

      return
    }
    if (phase === 'preview' || phase === 'ended') el.currentTime = 0
    if (el.paused)
      void el.play().catch(() => {
        if (el.error) onError()
      })
    else el.pause()
  }

  return (
    <span ref={slot} className="relative block aspect-video w-[720px] min-w-0 max-w-full">
      <span
        ref={root}
        style={full ? undefined : { aspectRatio: ratio }}
        className={
          full
            ? 'group/replay titlebar-no-drag fixed inset-0 m-0 block size-full max-h-none max-w-none overflow-hidden border-0 bg-black p-0'
            : 'group/replay absolute left-0 top-0 h-full max-w-full isolate block overflow-hidden rounded-xl bg-surface-sunken shadow-sm ring-1 ring-inset ring-line-control'
        }
        data-touch={touch || undefined}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse') return
          clearTimeout(hide.current)
          showTouch(true)
          hide.current = setTimeout(() => showTouch(false), 3200)
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <video
          ref={video}
          className="absolute inset-0 size-full object-contain"
          playsInline
          poster={poster}
          preload={poster && phase === 'preview' ? 'none' : 'metadata'}
          muted={muted}
          aria-label={name}
          src={src}
          onSeeked={(e) => {
            if (phase !== 'preview' || !cache) return
            const el = e.currentTarget

            cancelIdle(captureFrameTimer.current)
            captureFrameTimer.current = scheduleIdle(() => {
              captureFrameTimer.current = undefined
              if (el.isConnected && el.readyState >= 2) cache.rememberFrame(url, el)
            })
          }}
          onResize={(e) => {
            const { videoWidth, videoHeight } = e.currentTarget

            rememberRatio(videoWidth, videoHeight)
          }}
          onLoadedMetadata={(e) => {
            setBroken(false)
            const el = e.currentTarget

            el.playbackRate = rate
            rememberRatio(el.videoWidth, el.videoHeight)
            // Decode a still past the opening frame, even for cross-origin signed URLs.
            if (!poster && phase === 'preview' && el.paused && Number.isFinite(el.duration))
              el.currentTime = Math.min(1, el.duration * 0.15)
            else if (time > 0 && el.paused) el.currentTime = time
          }}
          onDurationChange={(e) => {
            const seconds = e.currentTarget.duration

            if (Number.isFinite(seconds)) setDuration(seconds)
          }}
          onTimeUpdate={(e) => {
            if (e.currentTarget.readyState && phase !== 'preview')
              setTime(e.currentTarget.currentTime)
          }}
          onPlay={() => setPhase('playing')}
          onPause={(e) => {
            setTime(e.currentTarget.currentTime)
            setPhase(e.currentTarget.ended ? 'ended' : 'paused')
          }}
          onEnded={() => setPhase('ended')}
          onError={() => {
            if (!loaded) return
            setBroken(true)
            onError()
          }}
        />
        <button
          type="button"
          className="absolute inset-0 grid place-items-center size-full cursor-pointer rounded-[inherit] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-line-focus"
          onClick={toggle}
          onDoubleClick={fullscreen}
          aria-label={action}
          disabled={broken}
        >
          {!playing && !broken && (
            <span className="absolute inset-0 grid place-items-center bg-black/30">
              <span className="grid size-14 place-items-center rounded-full bg-black/55 text-white shadow-lg ring-1 ring-inset ring-white/20 transition-transform group-hover/replay:scale-105 motion-reduce:transition-none">
                {phase === 'ended' ? (
                  <RotateCcw size={24} />
                ) : (
                  <Play className="ml-1 size-6" fill="currentColor" strokeWidth={1.5} />
                )}
              </span>
            </span>
          )}
        </button>
        {broken && (
          <span
            role="status"
            className="pointer-events-none absolute inset-0 grid place-items-center text-xs text-secondary"
          >
            {t('Video unavailable')}
          </span>
        )}
        <span
          className={`pointer-events-none absolute inset-x-2 flex opacity-0 transition-opacity duration-150 group-hover/replay:opacity-100 group-has-[:focus-visible]/replay:opacity-100 group-data-[touch]/replay:opacity-100 motion-reduce:transition-none ${showTimeline ? 'bottom-2 justify-center' : 'top-2 justify-end'}`}
        >
          <span
            className={`flex items-center gap-1 rounded-xl bg-black/80 p-1 text-xs text-white shadow-lg ring-1 ring-inset ring-white/10 group-hover/replay:pointer-events-auto group-has-[:focus-visible]/replay:pointer-events-auto group-data-[touch]/replay:pointer-events-auto ${showTimeline ? '@container w-full max-w-md' : 'w-fit'}`}
          >
            {showTimeline && (
              <>
                <button type="button" className={button} aria-label={action} onClick={toggle}>
                  {playing ? (
                    <Pause size={14} fill="currentColor" />
                  ) : (
                    <Play size={14} fill="currentColor" />
                  )}
                </button>
                <span className="hidden @[300px]:inline tabular-nums text-[11px]">
                  {clock(time)}
                </span>
                <input
                  type="range"
                  className="mx-1 h-1 min-w-0 flex-1 cursor-pointer accent-white"
                  aria-label={t('Seek')}
                  min={0}
                  max={duration}
                  step={0.05}
                  value={Math.min(time, duration)}
                  disabled={!duration}
                  onChange={(e) => {
                    const seconds = e.currentTarget.valueAsNumber

                    setTime(seconds)
                    if (video.current) video.current.currentTime = seconds
                  }}
                />
                <span className="hidden @[300px]:inline tabular-nums text-[11px] text-white/75">
                  {clock(duration)}
                </span>
                <button
                  type="button"
                  className={`${button} w-9`}
                  aria-label={t('Playback speed')}
                  onClick={() => {
                    const speeds = [0.5, 1, 1.5, 2]
                    const next = speeds[(speeds.indexOf(rate) + 1) % speeds.length]

                    if (video.current) video.current.playbackRate = next
                    setRate(next)
                  }}
                >
                  {rate}×
                </button>
                <button
                  type="button"
                  className={button}
                  aria-label={muted ? t('Unmute') : t('Mute')}
                  onClick={() => setMuted(!muted)}
                >
                  {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                </button>
              </>
            )}
            {download && (
              <button
                type="button"
                className={button}
                aria-label={t('Download')}
                onClick={download}
              >
                <Download size={15} />
              </button>
            )}
            <button
              type="button"
              className={button}
              aria-label={full ? t('Exit fullscreen') : t('Fullscreen')}
              onClick={fullscreen}
            >
              {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>
          </span>
        </span>
      </span>
    </span>
  )
}
