import clsx from 'clsx'
import { useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { PROVIDER_KIND_LIST, PROVIDER_KIND_META } from '../../lib/providerPresentation'

import { Field } from './shared'
import { inputClasses } from './styles'

import type {
  ProviderBillingMode,
  ProviderConnectionKind,
  ProviderConnectionScope,
} from '../../types/provider-connections'

export function AddProviderDialog({
  teamId,
  initialScope,
  isAdmin,
  onClose,
  onSaved,
}: {
  teamId: string
  initialScope: ProviderConnectionScope
  isAdmin: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const [scope, setScope] = useState<ProviderConnectionScope>(
    isAdmin ? initialScope : 'personal',
  )
  const [provider, setProvider] = useState<ProviderConnectionKind>('codex')
  const [billingMode, setBillingMode] = useState<ProviderBillingMode>('subscription')
  const [label, setLabel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [allowedModels, setAllowedModels] = useState('')
  const [saving, setSaving] = useState(false)

  const meta = PROVIDER_KIND_META[provider]

  function onProviderChange(next: ProviderConnectionKind) {
    setProvider(next)
    setBillingMode(PROVIDER_KIND_META[next].defaultBillingMode)
  }

  async function submit(e: React.SyntheticEvent) {
    e.preventDefault()
    const trimmedLabel =
      label.trim() || `${meta.label} (${scope === 'org' ? t('Team') : t('Personal')})`
    const models = allowedModels
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)

    setSaving(true)
    try {
      await api.atlasCreateProviderConnection(teamId, {
        scope,
        provider,
        billingMode,
        label: trimmedLabel,
        ...(billingMode === 'api_key' && apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(provider === 'custom-openai' && baseUrl.trim() ? { baseUrl: baseUrl.trim() } : {}),
        ...(models.length ? { limits: { allowedModels: models } } : {}),
      })
      toast.success(t('AI provider added'))
      onSaved()
      onClose()
    } catch (error) {
      toast.apiError(t('Could not add AI provider'), error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Add AI Provider')}
      description={t(
        'Connect an AI provider for your team or for your own personal use. Billing mode is kept strictly separate.',
      )}
      width={520}
      footer={
        <div className="flex justify-end gap-2 px-5 py-3">
          <Button size="sm" variant="secondary" disabled={saving} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={saving} onClick={(e) => void submit(e)}>
            {saving ? t('Adding…') : t('Add provider')}
          </Button>
        </div>
      }
    >
      <form className="space-y-4 p-5" onSubmit={(e) => void submit(e)}>
        {isAdmin && (
          <Field label={t('Ownership')}>
            <div className="grid grid-cols-2 gap-2">
              {(['org', 'personal'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setScope(option)}
                  className={clsx(
                    'rounded-lg border px-3 py-2 text-left text-[13px] transition-colors',
                    scope === option
                      ? 'border-accent bg-state-selected font-medium text-main'
                      : 'border-line-control text-secondary hover:bg-state-hover',
                  )}
                >
                  {option === 'org' ? t('Team / Org Shared') : t('My Personal Provider')}
                </button>
              ))}
            </div>
          </Field>
        )}

        <Field label={t('Provider')}>
          <select
            value={provider}
            onChange={(e) => onProviderChange(e.target.value as ProviderConnectionKind)}
            className={inputClasses}
          >
            {PROVIDER_KIND_LIST.map((kind) => (
              <option key={kind} value={kind}>
                {PROVIDER_KIND_META[kind].label}
              </option>
            ))}
          </select>
        </Field>

        <Field label={t('Billing mode')}>
          <div className="grid grid-cols-2 gap-2">
            {meta.supportsSubscription && (
              <button
                type="button"
                onClick={() => setBillingMode('subscription')}
                className={clsx(
                  'rounded-lg border px-3 py-2 text-left text-[13px] transition-colors',
                  billingMode === 'subscription'
                    ? 'border-accent bg-state-selected font-medium text-main'
                    : 'border-line-control text-secondary hover:bg-state-hover',
                )}
              >
                {t('Subscription')}
              </button>
            )}
            {meta.supportsApiKey && (
              <button
                type="button"
                onClick={() => setBillingMode('api_key')}
                className={clsx(
                  'rounded-lg border px-3 py-2 text-left text-[13px] transition-colors',
                  billingMode === 'api_key'
                    ? 'border-accent bg-state-selected font-medium text-main'
                    : 'border-line-control text-secondary hover:bg-state-hover',
                )}
              >
                {t('API Key')}
              </button>
            )}
          </div>
        </Field>

        <Field label={t('Display name')}>
          <input
            type="text"
            maxLength={120}
            value={label}
            placeholder={`${meta.label} (${scope === 'org' ? t('Team') : t('Personal')})`}
            onChange={(e) => setLabel(e.target.value)}
            className={inputClasses}
          />
        </Field>

        {billingMode === 'api_key' && (
          <Field
            label={t('API key')}
            hint={t('Encrypted at rest in the control plane and never exposed to runtime shells.')}
          >
            <input
              type="password"
              autoComplete="off"
              value={apiKey}
              placeholder={t('sk-…')}
              onChange={(e) => setApiKey(e.target.value)}
              className={inputClasses}
            />
          </Field>
        )}

        {provider === 'custom-openai' && (
          <Field label={t('Base URL')}>
            <input
              type="url"
              value={baseUrl}
              placeholder="https://api.example.com/v1"
              onChange={(e) => setBaseUrl(e.target.value)}
              className={inputClasses}
            />
          </Field>
        )}

        <Field
          label={t('Allowed models (optional)')}
          hint={t('Comma-separated model IDs to restrict this connection.')}
        >
          <input
            type="text"
            value={allowedModels}
            placeholder="gpt-5.4, claude-sonnet-4-6"
            onChange={(e) => setAllowedModels(e.target.value)}
            className={inputClasses}
          />
        </Field>
      </form>
    </Modal>
  )
}
