import assert from 'node:assert/strict'
import test from 'node:test'

import { atlasErrorInfo } from '../host/atlas/error.ts'
import { voiceTranscribe } from './workspace-voice.ts'

test('voice dictation uses the existing team transcription route and preserves upstream errors', async () => {
  const fetchBefore = globalThis.fetch
  const team = '0123456789abcdef01234567'
  // Deliberately use a view, not the entire underlying buffer.
  const recording = { filename: 'dictation.webm', bytes: Uint8Array.of(9, 17, 34, 99).subarray(1, 3), contentType: 'audio/webm' }
  let calls = 0

  globalThis.fetch = (async (url, init) => {
    assert.equal(url, `/_workspace/teams/${team}/voice-transcriptions`)
    assert.equal(init?.method, 'POST')
    assert.equal(new Headers(init?.headers).get('content-type'), null)
    assert.equal(new Headers(init?.headers).get('x-ngertiin-client'), 'workspace')
    assert.ok(init?.body instanceof FormData)
    const form = init.body
    const file = form.get('file')

    assert.ok(file instanceof File)
    assert.equal(file.name, recording.filename)
    assert.equal(file.type, recording.contentType)
    assert.deepEqual([...new Uint8Array(await file.arrayBuffer())], [17, 34])
    calls++
    if (calls === 1) {
      assert.equal(form.get('prompt'), 'Project terminology')

      return Response.json({ text: 'Hello', language: 'english' })
    }
    assert.equal(form.has('prompt'), false)

    return Response.json({ error: { code: 'voice_unavailable', message: 'Voice input is not available.' } }, { status: 503 })
  }) as typeof fetch

  try {
    assert.deepEqual(await voiceTranscribe(team, recording, 'Project terminology'), { text: 'Hello', language: 'english' })
    await assert.rejects(voiceTranscribe(team, recording), (error) => {
      assert.deepEqual(atlasErrorInfo(error), { code: 'voice_unavailable', message: 'Voice input is not available.' })

      return true
    })
    assert.equal(calls, 2)
  } finally {
    globalThis.fetch = fetchBefore
  }
})
