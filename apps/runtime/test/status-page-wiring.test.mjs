import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const dockerfile = readFileSync(new URL('../image/Dockerfile', import.meta.url), 'utf8')
const build = readFileSync(
  new URL('../../../scripts/build-runtime-image.sh', import.meta.url),
  'utf8',
)

test('the image hands OpenAB a display label and version for its status page', () => {
  assert.match(dockerfile, /^ARG RUNTIME_LABEL$/mu)
  assert.match(dockerfile, /^ARG RUNTIME_VERSION$/mu)
  assert.match(dockerfile, /^ENV OPENAB_RUNTIME_LABEL="\$\{RUNTIME_LABEL\}" \\$/mu)
  assert.match(dockerfile, /^ {4}OPENAB_RUNTIME_VERSION="\$\{RUNTIME_VERSION\}"$/mu)
})

test('the selected Codex image passes its own label and source runtime version', () => {
  assert.ok(build.includes('RUNTIME_LABEL=Codex'))
  assert.ok(build.includes('RUNTIME_VERSION='))
  assert.ok(build.includes('apps/runtime/package.json'))
})

test('the image turns on the runtime console with its state on the home volume', () => {
  assert.match(dockerfile, /^ {4}OPENAB_RUNTIME_CONSOLE=true \\$/mu)
  assert.match(dockerfile, /^ {4}OPENAB_RUNTIME_STATE_DIR=\/home\/node\/\.ngertiin-runtime \\$/mu)
  assert.match(
    dockerfile,
    /^ {4}OPENAB_RUNTIME_CONNECT_URL_TEMPLATE="ngertiin:\/\/connect-runtime\?url=\{url\}&code=\{code\}&exp=\{exp\}"$/mu,
  )
})
