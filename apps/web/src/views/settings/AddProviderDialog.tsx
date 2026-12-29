import { useState } from 'react'

import { api } from '../../api'
import { RuntimeModal } from '../../components/runtime/RuntimeModal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { ADDABLE_PROVIDER_KINDS, PROVIDER_KIND_META } from '../../lib/providerPresentation'

import { ModelRestrictions, ProviderMark, ModelDiscovery } from './ProviderFields'
import { Field } from './shared'
import { inputClasses } from './styles'

import type { ProviderConnectionKind } from '../../types/provider-connections'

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
  const [provider, setProvider] = useState<ProviderConnectionKind>(ADDABLE_PROVIDER_KINDS[0])
  const [label, setLabel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [allowedModels, setAllowedModels] = useState('')
  const [saving, setSaving] = useState(false)

  const meta = PROVIDER_KIND_META[provider]

  const custom = provider === 'custom-openai'
  const incomplete =
    !apiKey.trim() ||
    (custom && (!baseUrl.trim() || !allowedModels.split(',').some((v) => v.trim())))

  async function submit(e: React.SyntheticEvent) {
    e.preventDefault()
    if (incomplete) return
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
    <RuntimeModal
      scene="key"
      open
      onClose={onClose}
      title={t('Add API key')}
      width={500}
      headerDivider={false}
      focusFirstControl={false}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 px-5 pb-5 pt-3">
          <Button variant="ghost" disabled={saving} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            className="min-h-10 grow"
            disabled={saving || incomplete}
            type="submit"
            form="add-provider"
          >
            {saving ? t('Adding…') : t('Add API key')}
          </Button>
        </div>
      }
    >
      <form id="add-provider" className="space-y-4 px-5 py-3" onSubmit={(e) => void submit(e)}>
        <fieldset>
          <legend className="mb-2 text-[12.5px] font-medium text-secondary">{t('Provider')}</legend>
          <div className="grid gap-2 min-[400px]:grid-cols-2">
            {ADDABLE_PROVIDER_KINDS.map((kind) => (
              <label
                key={kind}
                className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-line-control px-3 py-3 text-[13px] text-secondary hover:bg-state-hover has-[:checked]:border-accent-primary has-[:checked]:bg-accent-primary/10 has-[:checked]:text-main has-[:focus-visible]:outline"
              >
                <ProviderMark provider={kind} />
                {PROVIDER_KIND_META[kind].label}
                <input
                  type="radio"
                  name="provider"
                  className="ml-auto size-3.5 shrink-0 accent-current"
                  value={kind}
                  checked={provider === kind}
                  onChange={() => {
                    setProvider(kind)
                    setApiKey('')
                    setAllowedModels('')
                    setBaseUrl('')
                  }}
                />
              </label>
            ))}
          </div>
        </fieldset>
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
          label={t('API key')}
          hint={t('Stored encrypted. Bots can use this key without seeing it.')}
        >
          <input
            type="password"
            autoComplete="off"
            value={apiKey}
            placeholder={t('Paste your API key')}
            onChange={(e) => setApiKey(e.target.value)}
            className={inputClasses}
          />
        </Field>

        {custom && (
          <ModelDiscovery
            teamId={teamId}
            baseUrl={baseUrl}
            apiKey={apiKey}
            onChange={setAllowedModels}
          />
        )}
        <ModelRestrictions provider={provider} value={allowedModels} onChange={setAllowedModels} />
      </form>
    </RuntimeModal>
  )
}
