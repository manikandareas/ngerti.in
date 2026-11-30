export type AgentHttpProductEvent =
  | { type: 'agent-setup-required'; message: string; reason?: 'reauthentication' }
  | { type: 'conversation-busy'; message: string }
  | { type: 'runtime-not-ready'; message: string }
  | { type: 'queued'; message: string; waitingFor?: string }

// ACP can wrap a revoked credential in JSON-RPC -32603 (Internal Error).
// Classify the credential failure, not that generic, potentially transient code.
// `runtime_auth_required` is the backend's name for the ACP `auth_required`
// refusal (-32000): the agent runtime itself is signed out.
export function agentReauthenticationEvent(error: {
  code?: unknown
  errorCode?: unknown
  message?: unknown
  errorText?: unknown
}): AgentHttpProductEvent | null {
  const code = error.errorCode ?? error.code
  const message = [error.message, error.errorText]
    .filter((value): value is string => typeof value === 'string')
    .join('\n')
  const terminalCode =
    typeof code === 'string' &&
    (code === 'runtime_auth_required' || /^refresh_token_(revoked|expired|reused)$/i.test(code))
  const terminalMessage =
    /\brefresh[ _-]token\b[^.\n]{0,160}\b(revoked|expired|reused|already been used)\b/i.test(
      message,
    )

  if (!terminalCode && !terminalMessage) return null

  return {
    type: 'agent-setup-required',
    reason: 'reauthentication',
    message:
      'Your runtime sign-in is no longer valid. Open the Runtimes page and sign in again for this agent’s runtime, then resend your message. For an external runtime, update its credentials on the host.',
  }
}

// Setup and busy states have dedicated UI; other failures retain diagnostics.
export function agentHttpProductEvent(error: {
  code?: unknown
  errorCode?: unknown
  message?: unknown
  errorText?: unknown
  [key: string]: unknown
}): AgentHttpProductEvent | null {
  const reauthentication = agentReauthenticationEvent(error)

  if (reauthentication) return reauthentication
  const code = error.errorCode ?? error.code
  const message =
    [error.message, error.errorText].find((value): value is string => typeof value === 'string') ??
    ''

  if (code === 'claude_code_setup_required' || code === 'codex_setup_required') {
    return { type: 'agent-setup-required', message }
  }
  // A Slack-bound conversation whose session is mid-turn on the Slack side:
  // an expected product state, not a stream failure.
  if (code === 'conversation_busy') {
    return { type: 'conversation-busy', message }
  }
  if (code === 'runtime_not_accepting_message') {
    return { type: 'runtime-not-ready', message }
  }
  // The runtime refused the start and the server put the message back in its queue.
  if (code === 'message_queued') {
    return { type: 'queued', message }
  }

  return null
}
