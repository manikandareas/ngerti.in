import { mock } from 'bun:test'
import * as actual from '@/lib/agent/projects/host'
import { buildDouble, makeInstaller } from '../double-registry'
const double = buildDouble('@/lib/agent/projects/host', actual)

await mock.module('@/lib/agent/projects/host', () => double)
export const useProjectHost = makeInstaller<typeof actual>('@/lib/agent/projects/host')
