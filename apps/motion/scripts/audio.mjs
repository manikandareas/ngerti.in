import { execFileSync } from 'node:child_process'
import { mkdir, writeFile, rename, readFile } from 'node:fs/promises'
import { parseEnv } from 'node:util'
import { kit, music } from '../audio/palette.mjs'
import { cache } from '../audio/cache.mjs'

const args = process.argv.slice(2)
const jobs = [...music, ...kit]
if (args.some((arg) => arg.startsWith('--') && !['--generate', '--usage'].includes(arg)))
  throw Error('Unknown audio option')
if (args.includes('--usage')) {
  // Report measured duration separately from provider charges and requested length.
  for (const job of jobs) {
    const { prefix, file, hit } = cache(job)
    if (!hit) continue
    const receipt = JSON.parse(await readFile(prefix + '.json', 'utf8'))
    const duration = Number(
      execFileSync('ffprobe', [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=nw=1:nk=1',
        file,
      ]),
    )
    const requested = job.body.duration_seconds ?? job.body.music_length_ms / 1000
    console.log(
      job.name,
      'requested',
      requested,
      's, returned',
      duration.toFixed(2),
      's, reported cost:',
      receipt.cost ?? 'unavailable',
    )
  }
  process.exit(0)
}
const names = args.filter((a) => !a.startsWith('--'))
if (names.some((n) => !jobs.some((j) => j.name === n))) throw Error('Unknown sound')
const selected = names.length
  ? jobs.filter((j) => names.includes(j.name))
  : [music.find((m) => m.name === 'bounce'), ...kit]
const required = selected.filter((j) => !cache(j).hit)
const score = required.reduce((n, j) => n + (j.body.music_length_ms || 0) / 1000, 0)
const sfx = required.reduce((n, j) => n + (j.body.duration_seconds || 0), 0)
console.log('Uncached:', required.map((j) => j.name).join(', ') || 'none')
console.log(
  'Estimate:',
  score,
  's music +',
  sfx.toFixed(2),
  's effects. Provider billing may vary.',
)
if (!required.length || !args.includes('--generate')) process.exit(0)
const key =
  process.env.ELEVENLABS_API_KEY ||
  parseEnv(await readFile('../../.env', 'utf8')).ELEVENLABS_API_KEY
if (!key) throw Error('Missing ElevenLabs key')
await mkdir('audio/cache', { recursive: true, mode: 0o700 })
for (const job of required) {
  const { prefix, file } = cache(job)
  // A pending receipt prevents blind retries if the network drops after charging.
  const pending = prefix + '.pending'
  await writeFile(pending, JSON.stringify(job, null, 2), { flag: 'wx' })
  const res = await fetch('https://api.elevenlabs.io/v1/' + job.endpoint, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify(job.body),
    signal: AbortSignal.timeout(180000),
    redirect: 'error',
  })
  if (!res.ok) {
    const detail = (await res.json().catch(() => ({}))).detail
    const code = String(detail?.status || detail?.[0]?.type || 'unknown')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 55)
    const message = String(detail?.message || detail?.[0]?.msg || '')
      .replaceAll(key, '[private]')
      .replace(/sk_[a-zA-Z0-9_-]+/g, '[private]')
      .slice(0, 220)
    if (res.status >= 400 && res.status < 500) await rename(pending, prefix + '.rejected')
    console.error(message)
    throw Error(`${job.name} rejected (${res.status} ${code})`)
  }
  if (!res.headers.get('content-type')?.startsWith('audio/')) throw Error('Unexpected response')
  const bytes = Buffer.from(await res.arrayBuffer())
  if (bytes.length < 500) throw Error('Invalid audio')
  const cost = Number(res.headers.get('character-cost')) || null
  await writeFile(prefix + '.part', bytes)
  await rename(prefix + '.part', file)
  await writeFile(
    pending,
    JSON.stringify({ ...job, cost, created: new Date().toISOString() }, null, 2),
  )
  await rename(pending, prefix + '.json')
  console.log('Cached', job.name, bytes.length, 'bytes, reported cost:', cost)
}
