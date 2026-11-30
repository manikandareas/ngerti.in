import { app } from 'electron'

import * as atlas from '../atlas.ts'
import { readConfig } from '../auth/config.ts'
import { configureLocalSetupHost } from './local-setup-host.ts'

configureLocalSetupHost({
  dataDir: () => app.getPath('userData'),
  userId: async () => (await readConfig()).userInfo?.id,
  transport: atlas,
})
