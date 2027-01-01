// The installed Pi CLI, packaged pi-acp, OpenAB, Ngertiin tools and DM route
// stay live. Only the model provider is a deterministic loopback stream.
import { randomUUID } from 'node:crypto'
import { lstat, readdir, realpath, symlink } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'

const model = 'fixture-pi'
const lines = Array.from({ length: 40 }, (_, i) => `Review ${i + 1} · A private project in 雪.`)
export const piAnswer = ['Public answer · 雪🙂', ...lines, 'Review complete.'].join('\n\n')

export async function piProvider(root: string, desktopHome: string, cli: string) {
  if (
    !basename(root).startsWith('ngertiin-parity-') ||
    (await realpath(root)) !== root ||
    desktopHome !== join(root, 'Private account with spaces')
  )
    throw Error('Expected an isolated desktop test home')
  const executable = await realpath(cli)
  const bin = join(root, '.local', 'bin', 'pi')
  if (!(await lstat(bin).catch(() => null))) await symlink(executable, bin)
  if ((await realpath(bin)) !== executable) throw Error('Unexpected fixture CLI')

  const key = randomUUID()
  let calls = 0
  const provider = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 120,
    maxRequestBodySize: 8 * 1024 * 1024,
    async fetch(request) {
      if (
        request.method !== 'POST' ||
        new URL(request.url).pathname !== '/v1/chat/completions' ||
        request.headers.get('authorization') !== `Bearer ${key}`
      )
        return new Response(null, { status: 403 })
      const body = await request.json()
      if (body.model !== model || !body.stream || !Array.isArray(body.messages))
        return new Response(null, { status: 400 })
      // The fixture never copies provider inputs into a reply, log or capture.
      const hasReply = body.tools?.some(
        (t: { function: { name: string } }) => t.function?.name === 'channel_post',
      )
      const canPost = hasReply && body.messages.at(-1)?.role !== 'tool'
      const n = ++calls
      console.log('Pi model request', n, canPost ? 'DM reply' : 'no DM tool')
      const id = `chatcmpl-${randomUUID()}`
      const stream = new ReadableStream({
        async start(controller) {
          const encoder = new TextEncoder()
          function send(delta: object, finish_reason: string | null = null) {
            const chunk = {
              id,
              object: 'chat.completion.chunk',
              created: Math.floor(Date.now() / 1000),
              model,
              choices: [{ index: 0, delta, finish_reason }],
            }
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`))
          }
          const args = (value: string) =>
            send({ tool_calls: [{ index: 0, function: { arguments: value } }] })
          try {
            send({ role: 'assistant', content: 'Private fixture marker. Keep this out of the DM.' })
            if (canPost) {
              send({
                tool_calls: [
                  {
                    index: 0,
                    id: `call_${randomUUID()}`,
                    type: 'function',
                    function: { name: 'channel_post', arguments: '' },
                  },
                ],
              })
              await Bun.sleep(220)
              args('{"text":"Public answer · 雪🙂')
              for (const line of [...lines, 'Review complete.']) {
                await Bun.sleep(420)
                if (request.signal.aborted) return
                args(JSON.stringify('\n\n' + line).slice(1, -1))
              }
              args('"}')
            }
            send({}, canPost ? 'tool_calls' : 'stop')
            controller.enqueue(encoder.encode('data: [DONE]\n\n'))
            controller.close()
            console.log('Pi stream complete', n)
          } catch {
            console.log('Pi stream detached', n)
          }
        },
      })
      return new Response(stream, {
        headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
      })
    },
  })

  return {
    stop: () => provider.stop(true),
    async configure(user: string) {
      if (!/^[a-z0-9-]+$/i.test(user)) throw Error('Unexpected fixture user')
      const hosts = join(desktopHome, 'local-runtime')
      const homes = (await readdir(hosts)).filter((name) => /^[a-f0-9]{64}$/u.test(name))
      if (homes.length !== 1) throw Error('Start one Full Local host in the fixture first')
      const home = join(hosts, homes[0], 'users', user, 'pi-home')
      if ((await realpath(home)) !== home || !(await lstat(home)).isDirectory())
        throw Error('Expected the fixture Pi home')
      const login = Bun.spawn(
        ['node', resolve(import.meta.dir, '../../runtime/image/pi-login.mjs')],
        {
          env: {
            HOME: home,
            PATH: process.env.PATH,
            NGERTIIN_AGENT_HOME: home,
            NGERTIIN_AGENT_EXECUTABLE: executable,
          },
          stdin: 'pipe',
          stdout: 'ignore',
          stderr: 'ignore',
        },
      )
      login.stdin.write(
        ['ngertiin-custom', `http://127.0.0.1:${provider.port}/v1`, model, key, ''].join('\n'),
      )
      login.stdin.end()
      if (await login.exited) throw Error('Pi fixture sign-in failed')
      console.log('Pi loopback model ready')
    },
  }
}
