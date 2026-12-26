import { mock } from 'bun:test'

import * as actual from '@/lib/agent/projects/git-checkout'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/agent/projects/git-checkout', actual)

await mock.module('@/lib/agent/projects/git-checkout', () => double)

export const useGitCheckout = makeInstaller<typeof actual>('@/lib/agent/projects/git-checkout')
