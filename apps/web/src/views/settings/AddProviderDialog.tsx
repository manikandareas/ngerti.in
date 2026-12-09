import { useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { PROVIDER_KIND_LIST, PROVIDER_KIND_META } from '../../lib/providerPresentation'

import { Field } from './shared'
import { inputClasses } from './styles'

import type { ProviderConnectionKind } from '../../types/provider-connections'

// Subscriptions are signed in on a computer; the organization adds API keys only.
const API_KEY_KINDS = PROVIDER_KIND_LIST.filter(
  (kind) => PROVIDER_KIND_META[kind].defaultBillingMode === 'api_key',
)

/** Adds an organization API key, served to runs through the proxy. */
export function AddProviderDialog({
  teamId,
  onClose,
  onSaved,
}: {
  teamId: string
  onClose: () => void
  onSaved: () => void
}) {
  const [provider, setProvider] = useState<ProviderConnectionKind>(API_KEY_KINDS[0])
  const [label, setLabel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [allowedModels, setAllowedModels] = useState('')
  const [saving, setSaving] = useState(false)

  const meta = PROVIDER_KIND_META[provider]

  async function submit(e: React.SyntheticEvent) {
    e.preventDefault()
    const trimmedLabel = label.trim() || meta.label
    const models = allowedModels
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)

    setSaving(true)
    try {
      await api.atlasCreateProviderConnection(teamId, {
        scope: 'org',
        provider,
        billingMode: 'api_key',
        backing: 'control_plane_proxy',
        label: trimmedLabel,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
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
      title={t('Add API key')}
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
        <Field label={t('Provider')}>
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value as ProviderConnectionKind)}
            className={inputClasses}
          >
            {API_KEY_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {PROVIDER_KIND_META[kind].label}
              </option>
            ))}
          </select>
        </Field>

        <Field label={t('Display name')}>
          <input
            type="text"
            maxLength={120}
            value={label}
            placeholder={meta.label}
            onChange={(e) => setLabel(e.target.value)}
            className={inputClasses}
          />
        </Field>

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
