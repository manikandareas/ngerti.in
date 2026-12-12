import { mock } from 'bun:test'

import * as actual from '@/lib/agent/verified-turn'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/agent/verified-turn', actual)

await mock.module('@/lib/agent/verified-turn', () => double)

export const useVerifiedTurn = makeInstaller<typeof actual>('@/lib/agent/verified-turn')
