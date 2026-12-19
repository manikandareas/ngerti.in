import { AgentProviderIcon } from '../../../components/agent/panel/icons'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { setupRuntimeName, usable } from '../../../lib/agentName'

import type { RuntimeInstance } from '../../../types/runtime'

export function FirstChatRuntimeSelect({
  runtimes,
  active,
  onValueChange,
  allowLater = false,
  disabled,
}: {
  runtimes: RuntimeInstance[]
  active?: RuntimeInstance
  onValueChange: (value: string) => void
  allowLater?: boolean
  disabled?: boolean
}) {
  const empty = { value: '', label: allowLater ? t('Set up later') : t('Choose a runtime') }
  const options = runtimes.map((runtime) => ({
    value: runtime.id,
    disabled: !usable(runtime),
    label: (
      <span className="flex min-w-0 items-center gap-2" title={runtime.label}>
        <AgentProviderIcon provider={runtime.provider} className="size-4 shrink-0" />
        <span className="truncate">{setupRuntimeName(runtime, runtimes)}</span>
      </span>
    ),
  }))

  return (
    <AppSelect
      ariaLabel={allowLater ? t('Chat runtime') : t('Choose a runtime')}
      className={allowLater ? 'min-w-0 flex-[1_1_12rem]' : 'w-52 max-w-full'}
      size={allowLater ? 'md' : 'sm'}
      disabled={disabled}
      value={active?.id ?? ''}
      onValueChange={onValueChange}
      options={allowLater ? [...options, empty] : [empty, ...options]}
    />
  )
}
