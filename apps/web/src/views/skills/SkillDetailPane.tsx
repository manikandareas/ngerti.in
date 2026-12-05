import { SkillPanel } from '../../components/secondary-sidebar/SkillPanel'
import type {
  SkillScope,
  TeamSkillHistory,
  TeamSkillObject,
  TeamSkillObjectDetail,
  TeamSkillSummary,
} from '../../api'
import type { TeamMember } from '../../types'
import type { RefObject } from 'react'

export type SkillDetailPaneProps = {
  teamId: string
  skill: TeamSkillSummary
  /** The store the skill is shown from, so the header names it. */
  scope: SkillScope
  files: TeamSkillObject[]
  history: TeamSkillHistory | null
  members: TeamMember[]
  skillMd: TeamSkillObjectDetail | null
  loading: boolean
  uploadKey: string
  onUploadKeyChange: (value: string) => void
  uploading: boolean
  canEdit: boolean
  canDelete: boolean
  fileInputRef: RefObject<HTMLInputElement | null>
  onUploadFile: (file: File, keyOverride?: string) => void
  onDeleteFile: (key: string) => void
  onDeleteSkill: () => void
  onClose: () => void
}

export function SkillDetailPane(props: SkillDetailPaneProps) {
  return <SkillPanel {...props} />
}
