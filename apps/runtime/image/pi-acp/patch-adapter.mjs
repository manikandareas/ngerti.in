// pi-acp 0.0.34 runs `npm view` on every new session and puts "New version available"
// at the start of the conversation, with no setting to turn it off. Pi is pinned in the
// image, so the notice only reaches members as noise in their chat. The build fails if
// the call is not found exactly once, so an adapter upgrade needs a reviewed port.
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const CALL = 'const updateNotice = buildUpdateNotice();'

export function patchAdapter(source) {
  const count = source.split(CALL).length - 1

  if (count !== 1) throw new Error(`Expected one pi-acp update notice call, found ${count}.`)

  return source.replace(CALL, 'const updateNotice = null;')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const target = process.argv[2]

  writeFileSync(target, patchAdapter(readFileSync(target, 'utf8')))
}
