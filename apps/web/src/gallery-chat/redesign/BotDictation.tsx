// Dictation redesign for the chat gallery: the take fills the composer card in place of the text.
// A wide waveform where the words would be; below it the timer and the ways out, each with its key.
/* eslint-disable react-refresh/only-export-components, sonarjs/pseudo-random -- gallery prototype: the demo take is random noise */
import clsx from 'clsx'
import { ArrowUp, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import {
  formatElapsed,
  isVoiceShortcut,
  waveformBars,
} from '../../components/agent/panel/voiceDictation'
import { Kbd } from '../../components/ui/kbd'
import { isMac } from '../../lib/platform'
import './bot-composer.css'

import type { VoicePhase } from '../../components/agent/panel/useVoiceDictation'

/** Bars 3px wide every 7px, up to 56px high; a slot not recorded yet is a dot. */
const STEP = 7
const BAR = 3
const HEIGHT = 56

function Waveform({ levels }: { levels: number[] }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const node = box.current

    if (!node) return
    const observer = new ResizeObserver(() => setWidth(node.clientWidth))

    observer.observe(node)

    return () => observer.disconnect()
  }, [])

  const bars = waveformBars(levels, width / STEP)

  return (
    // The oldest bars fade out at the left as the take scrolls.
    <div
      ref={box}
      className="w-full [mask-image:linear-gradient(to_right,transparent,black_18%)]"
      aria-hidden
    >
      <svg width={width} height={HEIGHT} className="block">
        {bars.map((level, index) => {
          const height = level === null ? BAR : Math.max(BAR, level * HEIGHT)

          return (
            <rect
              // Slots are positions, not items: the same slot shows a newer level each frame.
              key={index}
              x={index * STEP}
              y={(HEIGHT - height) / 2}
              width={BAR}
              height={height}
              rx={BAR / 2}
              className={clsx(
                'fill-current',
                level === null ? 'text-tertiary opacity-50' : 'text-primary',
              )}
            />
          )
        })}
      </svg>
    </div>
  )
}

/**
 * Same contract as DictationBar: Done (or the voice shortcut) puts the transcript in the field,
 * ↑ sends it once it is in, Cancel (or Esc) discards. While transcribing, Done and ↑ wait.
 */
export function BotDictation({
  phase,
  elapsedMs,
  levels,
  onCancel,
  onStop,
  onSend,
}: {
  phase: VoicePhase
  elapsedMs: number
  levels: number[]
  onCancel: () => void
  onStop: () => void
  onSend: () => void
}) {
  const done = useRef<HTMLButtonElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const recording = phase.kind === 'recording'

  // Keep the keyboard on the take so Esc and the shortcut reach it.
  useEffect(() => {
    ;(recording ? done : cancel).current?.focus({ preventScroll: true })
  }, [recording])

  return (
    <div
      role="group"
      aria-label={recording ? 'Recording voice input' : 'Transcribing…'}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          onCancel()
        } else if (recording && isVoiceShortcut(event.nativeEvent, isMac)) {
          event.preventDefault()
          onStop()
        }
      }}
    >
      <div className="grid h-[104px] place-items-center rounded-2xl bg-surface-sunken px-5">
        {recording ? (
          <Waveform levels={levels} />
        ) : (
          <span role="status" className="flex items-center gap-2 text-[13px] text-tertiary">
            <Loader2 className="size-4 animate-spin" />
            Transcribing…
          </span>
        )}
      </div>

      <div className="mt-2 flex items-center gap-1 pl-2">
        <span
          className={clsx(
            'size-2 rounded-full',
            recording ? 'animate-pulse bg-error' : 'bg-line-control',
          )}
          aria-hidden
        />
        <span className="ml-1.5 w-10 text-[14px] tabular-nums text-primary">
          {formatElapsed(elapsedMs)}
        </span>
        <span className="mx-1.5 h-4 w-px bg-line-control" aria-hidden />
        <button
          ref={done}
          type="button"
          onClick={onStop}
          disabled={!recording}
          aria-label="Done, insert text"
          className="inline-flex h-8 items-center gap-2 rounded-lg px-2 text-[14px] text-primary outline-none transition-colors hover:bg-state-hover focus-visible:ring-2 focus-visible:ring-line-control disabled:opacity-40"
        >
          Done
          <Kbd combo="mod+shift+U" className="bg-state-hover" />
        </button>
        <button
          ref={cancel}
          type="button"
          onClick={onCancel}
          aria-label="Cancel recording"
          className="inline-flex h-8 items-center gap-2 rounded-lg px-2 text-[14px] text-tertiary outline-none transition-colors hover:bg-state-hover hover:text-secondary focus-visible:ring-2 focus-visible:ring-line-control"
        >
          Cancel
          <Kbd combo="Esc" className="bg-state-hover" />
        </button>
        <div className="flex-1" />
        <button
          type="button"
          onClick={onSend}
          disabled={!recording}
          aria-label="Stop and send"
          title="Stop and send"
          className="bc-send grid size-9 place-items-center rounded-[10px]"
        >
          <ArrowUp className="size-[18px]" strokeWidth={2.25} />
        </button>
      </div>
    </div>
  )
}

const SAMPLE_TRANSCRIPT =
  'Can you check why the nightly build failed and post a short summary here?'

/** A pretend take for the gallery: random levels every 80ms, a second of transcribing after Done. */
export function useDemoDictation(onText: (text: string, send: boolean) => void) {
  const [phase, setPhase] = useState<VoicePhase>({ kind: 'idle' })
  const [levels, setLevels] = useState<number[]>([])
  const [elapsedMs, setElapsedMs] = useState(0)

  useEffect(() => {
    if (phase.kind !== 'recording') return
    const started = phase.startedAt
    const timer = setInterval(() => {
      // Speech comes in bursts: mostly quiet, sometimes loud.
      const loud = Math.random() < 0.55

      setLevels((all) => [...all.slice(-400), loud ? 0.2 + Math.random() * 0.8 : 0])
      setElapsedMs(Date.now() - started)
    }, 80)

    return () => clearInterval(timer)
  }, [phase])

  const finish = (send: boolean) => {
    setPhase({ kind: 'transcribing' })
    setTimeout(() => {
      setPhase({ kind: 'idle' })
      onText(SAMPLE_TRANSCRIPT, send)
    }, 1000)
  }

  return {
    phase,
    levels,
    elapsedMs,
    start: () => {
      setLevels([])
      setElapsedMs(0)
      setPhase({ kind: 'recording', startedAt: Date.now() })
    },
    onCancel: () => setPhase({ kind: 'idle' }),
    onStop: () => finish(false),
    onSend: () => finish(true),
  }
}
