type Atlas = typeof import('../atlas.ts')

export type LocalSetupTransport = Pick<Atlas,
  | 'createInstruction'
  | 'deleteInstruction'
  | 'listInstructions'
  | 'teamSkillsDeleteObject'
  | 'teamSkillsDeleteSkill'
  | 'teamSkillsListObjects'
  | 'teamSkillsPutObject'
  | 'updateInstruction'
>

type LocalSetupHost = {
  dataDir: () => string
  homeDir?: () => string
  userId: () => Promise<string | undefined>
  transport: LocalSetupTransport
}

let host: LocalSetupHost | undefined

export function configureLocalSetupHost(next: LocalSetupHost) {
  host = next
}

export function localSetupHost(): LocalSetupHost {
  if (!host) throw new Error('Local setup host is not configured')
  return host
}
