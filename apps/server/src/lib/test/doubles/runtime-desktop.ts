import { mock } from 'bun:test'

import * as actual from '@/lib/claude-code-preview/runtime-desktop'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/claude-code-preview/runtime-desktop', actual)

await mock.module('@/lib/claude-code-preview/runtime-desktop', () => double)

export const useRuntimeDesktop = makeInstaller<typeof actual>('@/lib/claude-code-preview/runtime-desktop')
