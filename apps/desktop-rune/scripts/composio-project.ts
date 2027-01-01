// Only the isolated server receives the project key. Do not put it in browser or Cargo arguments.
import { join } from 'node:path'
import { parseEnv } from 'node:util'

const cwd = join(import.meta.dir, '..')

export async function project() {
  const key = parseEnv(await Bun.file(join(cwd, '../../.env')).text()).NGERTIIN_COMPOSIO_API_KEY
  if (!key) throw Error('Composio project is not configured')
  // Do not provision a managed auth config in the project for a test.
  const check = Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      '-e',
      `import { composioRequest } from './src/lib/composio'
       const reply = await composioRequest('GET', '/auth_configs?toolkit_slug=slack&is_composio_managed=true&limit=200')
       if (!reply.items.some(item => item.toolkit?.slug === 'slack')) process.exit(1)`,
    ],
    {
      cwd: join(cwd, '../server'),
      env: {
        NODE_ENV: 'development',
        MONGODB_URI: 'mongodb://127.0.0.1:1/?directConnection=true',
        NGERTIIN_COMPOSIO_API_KEY: key,
        NGERTIIN_JWT_SECRET: crypto.randomUUID(),
      },
      stdout: 'ignore',
      stderr: 'ignore',
    },
  )
  if (await check.exited) throw Error('An existing managed Slack configuration is required')
  return { composioApiKey: key }
}
