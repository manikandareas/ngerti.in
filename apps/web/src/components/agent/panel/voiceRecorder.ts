import { recordingMimeType, waveRecording } from './voiceDictation'

export type VoiceRecorder = Pick<MediaRecorder, 'stop' | 'state'>

type Complete = (take: Blob | null) => void

async function recordWave(stream: MediaStream, complete: Complete): Promise<VoiceRecorder> {
  const context = new AudioContext()
  try {
    if (context.sampleRate < 16000) throw new Error('Unsupported microphone sample rate')
    const worklet = new URL('./dictation-pcm.js?no-inline', import.meta.url)
    await context.audioWorklet.addModule(worklet.href)
    if (context.state === 'suspended') await context.resume()
    const source = context.createMediaStreamSource(stream)
    const processor = new AudioWorkletNode(context, 'dictation-pcm', {
      channelCount: 1,
      channelCountMode: 'explicit',
      outputChannelCount: [1],
    })
    const chunks: ArrayBuffer[] = []
    let finished = false
    let stopping = false
    let timeout: ReturnType<typeof setTimeout> | undefined
    const finish = (result: Blob | null) => {
      if (finished) return
      finished = true
      clearTimeout(timeout)
      source.disconnect()
      processor.disconnect()
      processor.port.close()
      void context.close()
      complete(result)
    }
    processor.port.onmessage = ({ data }: MessageEvent<ArrayBuffer | null>) => {
      if (data === null) finish(chunks.length ? waveRecording(chunks) : null)
      else chunks.push(data)
    }
    processor.onprocessorerror = () => finish(null)
    // AudioWorklet outputs are silent unless the processor writes to them.
    source.connect(processor).connect(context.destination)
    const stop = () => {
      if (stopping || finished) return
      stopping = true
      source.disconnect()
      processor.port.postMessage('finish')
      timeout = setTimeout(() => finish(null), 1500)
    }
    for (const track of stream.getAudioTracks())
      track.addEventListener('ended', stop, { once: true })

    return {
      get state(): RecordingState {
        return stopping || finished ? 'inactive' : 'recording'
      },
      stop,
    }
  } catch (cause) {
    void context.close()
    throw cause
  }
}

export async function recordVoice(
  stream: MediaStream,
  complete: Complete,
  platform?: string,
): Promise<VoiceRecorder> {
  const mimeType = recordingMimeType(
    (type) => globalThis.MediaRecorder?.isTypeSupported(type) ?? false,
  )
  // WebKitGTK may advertise MP4 without producing any audio packets.
  if (
    (!mimeType || (platform === 'linux' && mimeType === 'audio/mp4')) &&
    typeof AudioWorkletNode !== 'undefined'
  )
    return recordWave(stream, complete)

  const media = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
  const chunks: Blob[] = []
  let failed = false
  media.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }
  media.onerror = () => {
    failed = true
  }
  media.onstop = () => {
    const type = media.mimeType || mimeType || chunks[0]?.type || 'audio/webm'
    complete(!failed && chunks.length ? new Blob(chunks, { type }) : null)
  }
  media.start(1000)
  return media
}
