import { mock } from 'bun:test'

import * as actual from '@/lib/cloud-compute/tasks'

import { buildDouble, makeInstaller } from '../double-registry'

const double = buildDouble('@/lib/cloud-compute/tasks', actual)

await mock.module('@/lib/cloud-compute/tasks', () => double)

export const useCloudComputeTasks = makeInstaller<typeof actual>('@/lib/cloud-compute/tasks')
