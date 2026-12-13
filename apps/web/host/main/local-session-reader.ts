import { readLocalSessionTranscript } from './local-session-transcript.ts'
import { listLocalAgentSessions, validateLocalSessionSource } from './local-sessions.ts'

const [action, rawSource, id] = process.argv.slice(2)
const source = validateLocalSessionSource(rawSource ?? '')
const sessions = await listLocalAgentSessions(source)

if (action === 'list') {
  process.stdout.write(JSON.stringify(sessions))
} else if (action === 'read' || action === 'attach') {
  const session = sessions.find((entry) => entry.id === id)

  if (!session) throw new Error('Select a recent session on this computer.')
  if (action === 'attach') {
    process.stdout.write(JSON.stringify(session.path))
  } else {
    const transcript = await readLocalSessionTranscript(source, session.path)

    if (!transcript.messages.length) throw new Error('This session has no messages to import.')
    process.stdout.write(JSON.stringify(transcript))
  }
} else {
  throw new Error('Unknown local session action.')
}
