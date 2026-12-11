import type {
  CreateInstructionInput,
  Instruction,
  InstructionListing,
  UpdateInstructionInput,
} from '../../src/types/instructions.ts'

type SkillScope = 'team' | 'personal'

/** The instruction and skill API calls local setup sync makes. */
export type LocalSetupTransport = {
  listInstructions: (teamId: string) => Promise<InstructionListing>
  createInstruction: (teamId: string, input: CreateInstructionInput) => Promise<Instruction>
  updateInstruction: (teamId: string, instructionId: string, input: UpdateInstructionInput) => Promise<Instruction>
  deleteInstruction: (teamId: string, instructionId: string) => Promise<void>
  teamSkillsListObjects: (teamId: string, scope?: SkillScope) => Promise<unknown>
  teamSkillsPutObject: (
    teamId: string,
    key: string,
    file: { filename: string; bytes: Uint8Array; contentType?: string },
    scope?: SkillScope,
  ) => Promise<unknown>
  teamSkillsDeleteObject: (teamId: string, key: string, scope?: SkillScope) => Promise<void>
  teamSkillsDeleteSkill: (
    teamId: string,
    name: string,
    scope?: SkillScope,
  ) => Promise<{ name: string; deletedCount: number; keys: string[] }>
}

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
