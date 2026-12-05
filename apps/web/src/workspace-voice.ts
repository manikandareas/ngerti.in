import { request } from './workspace-request.ts'
import { buildAtlasError } from '../electron/atlas/error.ts'

// Transport adaptation of electron/atlas/voice.ts (5f19c1db).
export async function voiceTranscribe(
  teamId: string,
  file: { filename: string; bytes: Uint8Array; contentType?: string },
  prompt?: string,
): Promise<{ text: string; language: string | null }> {
  if (file.bytes.byteLength > 25 * 1024 * 1024) {
    throw buildAtlasError('The recording is too long to transcribe.', 'recording_too_large')
  }
  const form = new FormData()
  if (prompt) form.set('prompt', prompt)
  form.set(
    'file',
    new Blob([new Uint8Array(file.bytes)], {
      type: file.contentType || 'application/octet-stream',
    }),
    file.filename,
  )

  return request(`/teams/${encodeURIComponent(teamId)}/voice-transcriptions`, 'POST', form, 90_000)
}
