// A disposable second Rune profile for losing the connection or a receipt.
// Only the two endpoints speak TLS. The relay never reads plaintext.
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer, Socket } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { Transform } from 'node:stream'
import { once } from 'node:events'

const root = await realpath(process.argv[2] ?? '')
if (!basename(root).startsWith('ngertiin-parity-'))
  throw Error('Provide a scripts/fixture.ts directory')
const home = 'Private account with spaces'
const profile = await Bun.file(join(root, home, 'profile.json')).json()
const origin = new URL(profile.serverOrigin)
if (
  origin.origin !== profile.serverOrigin ||
  origin.protocol !== 'https:' ||
  origin.hostname !== '127.0.0.1' ||
  Number(origin.port) < 1024 ||
  profile.serverCertificate !== join(root, 'ca.pem')
)
  throw Error('Expected a local HTTPS fixture')

const sockets = new Set<Socket>()
let online = true
let delay = 0
const relay = createServer((client) => {
  if (!online) return client.destroy()
  const server = new Socket()
  const replies = new Transform({
    transform(chunk, _, callback) {
      if (delay) setTimeout(() => callback(null, chunk), delay)
      else callback(null, chunk)
    },
  })
  const close = () => {
    client.destroy()
    server.destroy()
    replies.destroy()
    sockets.delete(client)
  }
  sockets.add(client)
  for (const socket of [server, client]) {
    socket.on('close', close)
    socket.on('error', close)
  }
  client.pipe(server)
  server.pipe(replies).pipe(client)
  server.connect(Number(origin.port), '127.0.0.1')
})
const target = await mkdtemp(join(await realpath(tmpdir()), 'ngertiin-parity-link-'))
let stop!: () => void
const stopped = new Promise<void>((resolve) => {
  stop = resolve
})
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
try {
  relay.listen(0, '127.0.0.1')
  await once(relay, 'listening')
  const address = relay.address()
  if (!address || typeof address === 'string') throw Error('Relay did not start')
  const serverCertificate = join(target, 'ca.pem')
  await copyFile(profile.serverCertificate, serverCertificate)
  await mkdir(join(target, home), { mode: 0o700 })
  await writeFile(
    join(target, home, 'profile.json'),
    JSON.stringify({
      version: 2,
      managerId: randomUUID(),
      serverOrigin: 'https://127.0.0.1:' + address.port,
      serverCertificate,
      projectRoot: target,
      uiPort: profile.uiPort,
    }),
    { mode: 0o600 },
  )
  console.log('NGERTIIN_RUNE_FIXTURE=' + target)
  console.log('Commands: down, up, lag, quit')
  const commands = console[Symbol.asyncIterator]()
  for (;;) {
    const command = await Promise.race([commands.next(), stopped])
    if (!command || command.done || command.value === 'quit') break
    switch (command.value) {
      case 'down':
        online = false
        for (const socket of sockets) socket.destroy()
        break
      case 'up':
        online = true
        delay = 0
        break
      case 'lag':
        delay = 1600
        break
      default:
        continue
    }
    console.log(online ? (delay ? 'Delaying responses' : 'Link up') : 'Link down')
  }
} finally {
  relay.close()
  for (const socket of sockets) socket.destroy()
  await rm(target, { recursive: true, force: true })
}
process.exit(0)
