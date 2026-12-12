import { mock } from 'bun:test'

import * as actual from '@/lib/agent/chief-store'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/agent/chief-store', actual)

await mock.module('@/lib/agent/chief-store', () => double)

export const useChiefStore = makeInstaller<typeof actual>('@/lib/agent/chief-store')
