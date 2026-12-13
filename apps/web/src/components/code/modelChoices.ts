import { t } from '../../i18n'
import type { Choice } from '../../lib/projectAttempts'
import type { Project } from '../../lib/projectRegistry'
import type { RuntimeInstance } from '../../types/runtime'
import type { CodeDraft } from '../../app/workspace/code/workMode'

export type ComparisonProps = {
  teamId: string
  options: RuntimeInstance[]
  project: Project
  draft: CodeDraft
}
export const account = (agent: RuntimeInstance) =>
  agent.label +
  ' · ' +
  (agent.apiKeyOf
    ? agent.apiKeyOf.scope === 'personal'
      ? t('Personal API key')
      : t('Organization API key')
    : t('Signed-in account'))
export const matches = (choice: Choice, agent: RuntimeInstance) =>
  choice.runtimeId === (agent.apiKeyOf?.runtimeId ?? agent.id) &&
  choice.providerConnectionId === agent.apiKeyOf?.connectionId
