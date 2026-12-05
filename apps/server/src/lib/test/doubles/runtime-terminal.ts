import { mock } from 'bun:test'

import * as actual from '@/lib/claude-code-preview/runtime-terminal'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/claude-code-preview/runtime-terminal', actual)

await mock.module('@/lib/claude-code-preview/runtime-terminal', () => double)

export const useRuntimeTerminal = makeInstaller<typeof actual>('@/lib/claude-code-preview/runtime-terminal')
