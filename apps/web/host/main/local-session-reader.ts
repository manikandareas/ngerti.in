// Native code opens the selected file and checks its identity. The reader
// only parses bytes on stdin. No renderer-supplied path is opened here.
import { text } from 'node:stream/consumers'

import { parseLocalSessionTranscript } from './local-session-transcript.ts'
import {
  listLocalAgentSessions,
  recentSessionFiles,
  validateLocalSessionSource,
} from './local-sessions.ts'
import type { SessionPreview } from './local-sessions.ts'

const [action, rawSource] = process.argv.slice(2)
const source = validateLocalSessionSource(rawSource ?? '')

if (action === 'candidates') {
  process.stdout.write(JSON.stringify(await recentSessionFiles(source)))
} else if (action === 'list') {
  const previews = JSON.parse(await text(process.stdin)) as SessionPreview[]
  if (
    !Array.isArray(previews) ||
    previews.length > 24 ||
    previews.some((row) => typeof row?.head !== 'string')
  )
    throw new Error('Invalid local session previews.')
  process.stdout.write(JSON.stringify(await listLocalAgentSessions(source, previews)))
} else if (action === 'read') {
  const transcript = parseLocalSessionTranscript(
    source,
    'Imported session',
    await text(process.stdin),
  )
  if (!transcript.messages.length) throw new Error('This session has no messages to import.')
  process.stdout.write(JSON.stringify(transcript))
} else {
  throw new Error('Unknown local session action.')
}
