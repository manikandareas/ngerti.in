import { Cable, ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { AgentProviderIcon } from '../../components/agent/panel/icons'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { request } from '../../workspace-request'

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
  if (provider === 'custom-openai')
    return (
      <Field
        label={t('Model IDs')}
        hint={t('Required for this provider. Separate model IDs with commas.')}
      >
        <input
          required
          value={value}
          spellCheck={false}
          placeholder={examples[provider]}
          className={inputClasses}
          onChange={(e) => onChange(e.target.value)}
        />
      </Field>
    )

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

export function ModelDiscovery({
  teamId,
  baseUrl,
  apiKey,
  onChange,
}: {
  teamId: string
  baseUrl: string
  apiKey: string
  onChange: (models: string) => void
}) {
  const [result, setResult] = useState<{ url: string; key: string; models: string[] } | null>(null)
  const [busy, setBusy] = useState(false)
  const models = result?.url === baseUrl && result.key === apiKey ? result.models : undefined

  async function check() {
    setBusy(true)
    try {
      const { models } = await request<{ models: string[] }>(
        `/teams/${encodeURIComponent(teamId)}/providers/check-models`,
        'POST',
        { baseUrl, apiKey },
      )

      setResult({ url: baseUrl, key: apiKey, models })
    } catch {
      setResult({ url: baseUrl, key: apiKey, models: [] })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-2 text-xs text-secondary">
      <Button
        type="button"
        variant="secondary"
        size="sm"
        disabled={busy || !baseUrl.trim() || !apiKey.trim()}
        onClick={() => void check()}
      >
        {busy ? t('Checking…') : t('Test connection and list models')}
      </Button>
      {models &&
        (models.length ? (
          <select
            className={inputClasses}
            aria-label={t('Choose a model')}
            value=""
            onChange={(e) => onChange(e.target.value)}
          >
            <option value="" disabled>
              {t('Connected · Choose a model')}
            </option>
            {models.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        ) : (
          <p role="status">
            {t('Could not list models. Check the URL and key or enter a model ID manually.')}
          </p>
        ))}
    </div>
  )
}
