import { mock } from 'bun:test'

import * as actual from '@/lib/claude-code-preview/runtime-provider-probe'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/claude-code-preview/runtime-provider-probe', actual)

await mock.module('@/lib/claude-code-preview/runtime-provider-probe', () => double)
export const useRuntimeProviderProbe = makeInstaller<typeof actual>('@/lib/claude-code-preview/runtime-provider-probe')
