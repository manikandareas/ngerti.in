import { Check, KeyRound } from 'lucide-react'

import { AgentProviderIcon } from '../../../components/agent/panel/icons'
import { Button } from '../../../components/ui/button'
import { AppSelect } from '../../../components/ui/select'
import { t } from '../../../i18n'
import { setupRuntimeName, usable } from '../../../lib/agentName'
import { providerBillingBadge } from '../../../lib/providerPresentation'

import type { RuntimeInstance } from '../../../types/runtime'

export function FirstAccount({
  runtime,
  choices,
}: {
  runtime: RuntimeInstance
  choices: RuntimeInstance[]
}) {
  const name = setupRuntimeName(runtime, choices)
  const info = [
    runtime.apiKeyOf ? undefined : providerBillingBadge(runtime),
    runtime.local?.deviceLabel,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <span
      className="flex min-w-0 items-center gap-3 text-left"
      title={[name, info].filter(Boolean).join(' · ')}
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-surface-sunken">
        {runtime.apiKeyOf ? (
          <KeyRound className="size-5" />
        ) : (
          <AgentProviderIcon provider={runtime.provider} className="size-5" />
        )}
      </span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium text-main">{name}</span>
        {info && <span className="block truncate text-xs leading-5 text-secondary">{info}</span>}
      </span>
    </span>
  )
}

export function FirstChatRuntimeSelect({
  runtimes,
  active,
  onValueChange,
  allowLater = false,
  disabled,
  offerId,
  managed,
}: {
  offerId?: string
  managed?: boolean
  runtimes: RuntimeInstance[]
  active?: RuntimeInstance
  onValueChange: (value: string) => void
  allowLater?: boolean
  disabled?: boolean
}) {
  const empty = { value: '', label: allowLater ? t('Set up later') : t('Choose account') }
  const options = runtimes.map((runtime) => ({
    value: runtime.id,
    disabled: !usable(runtime),
    label: <FirstAccount runtime={runtime} choices={runtimes} />,
  }))

  if (offerId) {
    const label = (
      <span className="flex min-w-0 items-center gap-3 text-left">
        <img src="/favicon.svg" alt="" className="size-9 shrink-0 rounded-[10px]" />
        <span className="min-w-0">
          <span className="block truncate text-sm font-medium text-main">Ngertiin AI</span>
          <span className="block text-xs leading-5 text-secondary">
            {t('Private Computer included')}
          </span>
        </span>
      </span>
    )

    if (!allowLater && !options.length)
      return (
        <Button
          type="button"
          variant="plain"
          className="flex min-h-[60px] w-full items-center justify-between gap-2 rounded-xl border border-line-control px-3 py-2 hover:bg-state-hover aria-pressed:bg-state-selected"
          aria-pressed={Boolean(managed)}
          disabled={disabled}
          onClick={() => onValueChange(managed ? '' : offerId)}
        >
          {label}
          {managed && <Check aria-hidden className="size-4 shrink-0 text-main" />}
        </Button>
      )

    options.unshift({ value: offerId, disabled: false, label })
  }

  return (
    <AppSelect
      ariaLabel={t('Choose account')}
      className="w-full min-w-0"
      triggerClassName="min-h-[60px] rounded-xl px-3 py-2"
      size={allowLater ? 'md' : 'sm'}
      disabled={disabled}
      value={managed && offerId ? offerId : (active?.id ?? '')}
      onValueChange={onValueChange}
      options={allowLater ? [...options, empty] : [empty, ...options]}
    />
  )
}
