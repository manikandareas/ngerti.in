import { mock } from 'bun:test'

import * as actual from '@/lib/claude-code-preview/runtime-registry-credentials'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/claude-code-preview/runtime-registry-credentials', actual)

await mock.module('@/lib/claude-code-preview/runtime-registry-credentials', () => double)
export const useRuntimeRegistryCredentials = makeInstaller<typeof actual>('@/lib/claude-code-preview/runtime-registry-credentials')
