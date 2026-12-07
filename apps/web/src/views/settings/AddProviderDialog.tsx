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
  ProviderBacking,
  ProviderBillingMode,
  ProviderConnectionKind,
  ProviderConnectionScope,
} from '../../types/provider-connections'

function defaultBacking(
  scope: ProviderConnectionScope,
  billingMode: ProviderBillingMode,
): ProviderBacking {
  if (billingMode === 'api_key') return 'control_plane_proxy'

  return scope === 'org' ? 'vps_org_slot' : 'vps_user_sandbox'
}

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
  const [backing, setBacking] = useState<ProviderBacking>(
    defaultBacking(isAdmin ? initialScope : 'personal', 'subscription'),
  )
  const [label, setLabel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [allowedModels, setAllowedModels] = useState('')
  const [saving, setSaving] = useState(false)

  const meta = PROVIDER_KIND_META[provider]

  function onScopeChange(nextScope: ProviderConnectionScope) {
    setScope(nextScope)
    setBacking(defaultBacking(nextScope, billingMode))
  }

  function onBillingModeChange(nextBilling: ProviderBillingMode) {
    setBillingMode(nextBilling)
    setBacking(defaultBacking(scope, nextBilling))
  }

  function onProviderChange(next: ProviderConnectionKind) {
    const nextBilling = PROVIDER_KIND_META[next].defaultBillingMode

    setProvider(next)
    setBillingMode(nextBilling)
    setBacking(defaultBacking(scope, nextBilling))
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
        backing,
        label: trimmedLabel,
        ...(billingMode === 'api_key' && backing !== 'local_device' && apiKey.trim()
          ? { apiKey: apiKey.trim() }
          : {}),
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
                  onClick={() => onScopeChange(option)}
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
                onClick={() => onBillingModeChange('subscription')}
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
                onClick={() => onBillingModeChange('api_key')}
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

        {scope === 'personal' && (
          <Field
            label={t('Where credentials run')}
            hint={
              backing === 'local_device'
                ? t(
                    'Zero-trust local mode: credentials stay exclusively on your Mac (Full Local Runtime) and never touch the org VPS.',
                  )
                : billingMode === 'subscription'
                  ? t(
                      'Runs inside your own isolated per-user VPS container volume for 24/7 Tasks and Routines.',
                    )
                  : t(
                      'Encrypted in the control plane and served via short-lived per-run proxy tokens; raw keys never enter runtime shells.',
                    )
            }
          >
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  setBacking(
                    billingMode === 'subscription' ? 'vps_user_sandbox' : 'control_plane_proxy',
                  )
                }
                className={clsx(
                  'rounded-lg border px-3 py-2 text-left text-[13px] transition-colors',
                  backing !== 'local_device'
                    ? 'border-accent bg-state-selected font-medium text-main'
                    : 'border-line-control text-secondary hover:bg-state-hover',
                )}
              >
                {billingMode === 'subscription'
                  ? t('My VPS Sandbox (24/7)')
                  : t('Encrypted VPS Proxy')}
              </button>
              <button
                type="button"
                onClick={() => setBacking('local_device')}
                className={clsx(
                  'rounded-lg border px-3 py-2 text-left text-[13px] transition-colors',
                  backing === 'local_device'
                    ? 'border-accent bg-state-selected font-medium text-main'
                    : 'border-line-control text-secondary hover:bg-state-hover',
                )}
              >
                {t('Local Mac only (Zero-trust)')}
              </button>
            </div>
          </Field>
        )}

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

        {billingMode === 'api_key' && backing !== 'local_device' && (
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
