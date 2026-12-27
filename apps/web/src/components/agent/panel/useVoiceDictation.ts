import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '../../../api'
import { locale, t } from '../../../i18n'
import { workspaceDesktopBridge } from '../../../workspace-oauth'
import { toast } from '../../ui/toast'

import {
  MAX_RECORDING_MS,
  VOICE_PROMPT,
  appendLevel,
  dictationText,
  levelFromSamples,
  openMicrophone,
  recordingFilename,
} from './voiceDictation'
import { recordVoice, type VoiceRecorder } from './voiceRecorder'
import { createTakes } from './voiceTakes'

export type VoicePhase =
  { kind: 'idle' } | { kind: 'recording'; startedAt: number } | { kind: 'transcribing' }

/** Why the microphone would not start, in words the person can act on. */
function microphoneHelp(cause: unknown): string {
  const name = (cause as { name?: unknown } | null)?.name

  if (name === 'NotAllowedError' || name === 'SecurityError')
    return t('Allow Ngertiin to use the microphone in System Settings, then try again.')
  if (name === 'NotFoundError') return t('No microphone was found.')

  return t('The microphone could not be started.')
}

/** How often the waveform takes a level, as on iOS. */
const METER_MS = 60

const noMeter = () => {
  // No meter to stop.
}

/**
 * Samples the stream's level every `METER_MS` into `onLevel`, through an
 * `AnalyserNode` on the same stream. Returns what stops it. A context that
 * starts suspended is resumed, or the waveform would stay flat.
 */
function meterStream(stream: MediaStream, onLevel: (level: number) => void): () => void {
  const context = new AudioContext()

  if (context.state === 'suspended')
    context.resume().catch(() => {
      // The waveform stays flat; the recording itself is unaffected.
    })
  const analyser = context.createAnalyser()

  analyser.fftSize = 1024
  context.createMediaStreamSource(stream).connect(analyser)
  const samples = new Uint8Array(analyser.fftSize)
  const id = setInterval(() => {
    analyser.getByteTimeDomainData(samples)
    onLevel(levelFromSamples(samples))
  }, METER_MS)

  return () => {
    clearInterval(id)
    context.close().catch(() => {
      // Already closed: nothing left to release.
    })
  }
}

/**
 * One voice-input take: record, then transcribe and hand the text over.
 * Cancelling, or the composer going away, discards the recording. With
 * `meter`, `levels` holds the take's recent microphone levels for a waveform.
 * `stop({ send: true })` asks the caller to send the text once it is in.
 */
export function useVoiceDictation({
  teamId,
  onText,
  meter = false,
}: {
  teamId?: string
  onText: (text: string, options: { send: boolean }) => void
  meter?: boolean
}) {
  const [phase, setPhase] = useState<VoicePhase>({ kind: 'idle' })
  const [now, setNow] = useState(() => Date.now())
  const [levels, setLevels] = useState<number[]>([])
  const recorder = useRef<VoiceRecorder | null>(null)
  // Which take's transcript may still land, and whether ↑ asked to send it.
  // Created once, on the first render; it never changes, so it needs no ref.
  const [takes] = useState(createTakes)
  // Set by Discard and by unmounting: a take that was still asking for the microphone is
  // dropped when the stream arrives, and a finished one is not transcribed.
  const discard = useRef(false)
  const opening = useRef(false)
  const onTextRef = useRef(onText)

  useEffect(() => {
    onTextRef.current = onText
  }, [onText])

  const stop = useCallback(
    (options?: { send?: boolean }) => {
      if (recorder.current?.state !== 'recording') return
      takes.stop(options)
      recorder.current.stop()
    },
    [takes],
  )

  // While recording this discards the take; while transcribing, its transcript.
  const cancel = useCallback(() => {
    discard.current = true
    takes.discard()
    if (recorder.current?.state === 'recording') recorder.current.stop()
    else setPhase((current) => (current.kind === 'transcribing' ? { kind: 'idle' } : current))
  }, [takes])

  const start = useCallback(async () => {
    // One take at a time, including one still waiting on the permission prompt.
    if (!teamId || recorder.current || opening.current) return
    opening.current = true
    discard.current = false
    let stream: MediaStream | null = null
    const id = takes.begin()
    let stopMeter = noMeter

    const complete = (take: Blob | null) => {
      stopMeter()
      for (const track of stream?.getTracks() ?? []) track.stop()
      recorder.current = null
      if (discard.current || !take) {
        if (!discard.current) toast.error(t('Voice input failed'), microphoneHelp(null))
        setPhase({ kind: 'idle' })

        return
      }
      const type = take.type

      setPhase({ kind: 'transcribing' })
      void take
        .arrayBuffer()
        .then((buffer) =>
          api.voiceTranscribe(
            teamId,
            { filename: recordingFilename(type), bytes: new Uint8Array(buffer), contentType: type },
            VOICE_PROMPT,
          ),
        )
        .then((reply) => dictationText(reply, locale))
        .then((text) => {
          const landing = takes.land(id, text)

          if (landing) onTextRef.current(text, landing)
          else if (takes.isCurrent(id) && !text.trim())
            toast.info(t('No speech was heard'), t('Try again closer to the microphone.'))
        })
        .catch((err: unknown) => {
          if (takes.isCurrent(id)) toast.apiError(t('Voice input failed'), err)
        })
        .finally(() => {
          if (takes.isCurrent(id)) setPhase({ kind: 'idle' })
        })
    }
    try {
      const desktop = workspaceDesktopBridge()
      if (desktop?.requestMicrophone && !(await desktop.requestMicrophone(locale === 'id'))) return
      if (discard.current) return
      stream = await openMicrophone(
        () => navigator.mediaDevices.getUserMedia({ audio: true }),
        () => discard.current,
      )
      if (!stream) return
      const media = await recordVoice(stream, complete, desktop?.platform)
      recorder.current = media
      if (discard.current) {
        media.stop()
        return
      }
    } catch (cause) {
      for (const track of stream?.getTracks() ?? []) track.stop()
      if (!discard.current) toast.error(t('Voice input could not start'), microphoneHelp(cause))
      return
    } finally {
      opening.current = false
    }
    setLevels([])
    if (meter) {
      try {
        stopMeter = meterStream(stream, (level) => setLevels((prev) => appendLevel(prev, level)))
      } catch {
        // Missing waveform support does not prevent recording.
      }
    }
    setNow(Date.now())
    setPhase({ kind: 'recording', startedAt: Date.now() })
  }, [teamId, meter, takes])

  const toggle = useCallback(() => {
    if (phase.kind === 'recording') stop()
    else if (phase.kind === 'idle') void start()
  }, [phase.kind, start, stop])

  // The timer, and the cap that ends a take left running.
  useEffect(() => {
    if (phase.kind !== 'recording') return
    const id = setInterval(() => {
      setNow(Date.now())
      if (Date.now() - phase.startedAt >= MAX_RECORDING_MS) stop()
    }, 500)

    return () => clearInterval(id)
  }, [phase, stop])

  useEffect(
    () => () => {
      discard.current = true
      takes.discard()
      if (recorder.current?.state === 'recording') recorder.current.stop()
    },
    [takes],
  )

  return {
    phase,
    elapsedMs: phase.kind === 'recording' ? now - phase.startedAt : 0,
    levels,
    available: Boolean(teamId),
    start,
    stop,
    cancel,
    toggle,
  }
}
