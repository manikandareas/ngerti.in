import { spawnSync } from 'node:child_process'
import { dir, format } from './formats.mjs'
import { chromePath } from './browser.mjs'

await import(format === 'send' ? '../campaigns/before-send/compose.mjs' : './compose.mjs')

const run = spawnSync(
  'node_modules/.bin/hyperframes',
  [
    'render',
    dir,
    '--fps',
    '60',
    '--quality',
    'high',
    '--workers',
    process.env.WORKERS || '3',
    '--output',
    'build/' + format + '.mp4',
  ],
  {
    stdio: 'inherit',
    env: {
      ...process.env,
      ELEVENLABS_API_KEY: undefined,
      HYPERFRAMES_BROWSER_PATH: chromePath,
      HYPERFRAMES_NO_TELEMETRY: '1',
      HF_CLI_TELEMETRY_DISABLED: '1',
    },
  },
)
if (run.status !== 0) throw run.error || Error('HyperFrames capture failed')
