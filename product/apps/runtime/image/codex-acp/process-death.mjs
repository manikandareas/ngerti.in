// App Server's death, which a turn waiting for turn/completed races. Then the
// adapter exits after stdout drains, so the failed turn's error still reaches
// OpenAB, which starts a fresh adapter for the next message.
let ngertiinCodexDeathReject
const ngertiinCodexDeath = new Promise((_, reject) => {
  ngertiinCodexDeathReject = reject
})

ngertiinCodexDeath.catch(() => {})

function ngertiinCodexDied(code, signal) {
  const reason = signal
    ? `process terminated by signal ${signal}`
    : `process exited with code ${code}`

  logger.log(`Codex App Server died: ${reason}`)
  ngertiinCodexDeathReject(
    RequestError.internalError(undefined, ngertiinProcessDeathMessage('Codex', reason)),
  )
  setImmediate(() => process.stdout.write('', () => process.exit(1)))
}
