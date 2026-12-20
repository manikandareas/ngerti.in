import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
export function cache(job) {
  const hash = createHash('sha256').update(JSON.stringify(job)).digest('hex').slice(0, 16)
  const prefix = 'audio/cache/' + job.name + '-' + hash
  return { prefix, file: prefix + '.mp3', hit: existsSync(prefix + '.mp3') }
}
