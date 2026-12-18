import { Cable, ChevronRight } from 'lucide-react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { t } from '../../i18n'

import { Field } from './shared'
import { inputClasses } from './styles'

import type { ProviderConnectionKind } from '../../types/provider-connections'

export function ProviderMark({ provider }: { provider: ProviderConnectionKind }) {
  if (provider === 'custom-openai')
    return <Cable className="size-5 shrink-0 text-secondary" aria-hidden />
  return (
    <AgentProviderIcon
      className="size-5 shrink-0"
      provider={
        provider === 'openai-api'
          ? 'codex'
          : provider === 'anthropic-api'
            ? 'claude-code'
            : 'muse-code'
      }
    />
  )
}

const examples = {
  'openai-api': 'gpt-5.4, gpt-5.4-mini',
  'anthropic-api': 'claude-sonnet-4-6, claude-opus-4-6',
  'muse-code': 'muse-spark',
  'custom-openai': 'model-a, model-b',
}

export function ModelRestrictions({
  provider,
  value,
  onChange,
  expanded = false,
}: {
  provider: ProviderConnectionKind
  value: string
  onChange: (models: string) => void
  expanded?: boolean
}) {
  return (
    <details open={expanded} className="group border-t border-line-control/60 pt-3">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-[13px] font-medium text-secondary hover:text-main [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3.5 group-open:rotate-90" />
        {t('Model access')}
        <span className="ml-auto text-xs font-normal text-tertiary">
          {value.trim() ? t('Restricted') : t('All models')}
        </span>
      </summary>
      <div className="mt-3">
        <Field
          label={t('Allowed models (optional)')}
          hint={t('Separate model IDs with commas. Leave blank to allow all models.')}
        >
          <input
            spellCheck={false}
            value={value}
            placeholder={examples[provider]}
            onChange={(e) => onChange(e.target.value)}
            className={inputClasses}
          />
        </Field>
      </div>
    </details>
  )
}
