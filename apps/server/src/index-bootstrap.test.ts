import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from 'bun:test'

// Telemetry must be set up before any module caches a metric instrument, or
// every metric stays a no-op. Import sorting once moved this import down and
// metrics silently stopped being exported.
test('the telemetry bootstrap follows the runtime version gate and precedes application imports', () => {
  const source = readFileSync(join(import.meta.dir, 'index.ts'), 'utf8')
  const imports = source.split('\n').filter((line) => line.startsWith('import '))

  expect(imports.slice(0, 2)).toEqual(["import './runtime-version'", "import '@/otel/bootstrap'"])
  expect(readFileSync(join(import.meta.dir, 'runtime-version.ts'), 'utf8').split('\n').some((line) => /^import\b/u.test(line.trimStart()))).toBe(false)
})
