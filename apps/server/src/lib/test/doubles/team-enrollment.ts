import { mock } from 'bun:test'

import * as actual from '@/lib/identity/team-enrollment'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/identity/team-enrollment', actual)

await mock.module('@/lib/identity/team-enrollment', () => double)

export const useTeamEnrollment = makeInstaller<typeof actual>('@/lib/identity/team-enrollment')
