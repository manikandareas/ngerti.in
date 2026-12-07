import { useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { BoxAccessFields } from './BoxAccessFields'
import { Field } from './shared'
import { inputClasses } from './styles'
import { useBoxAccessChoice } from './useBoxAccessChoice'

import type { ProviderConnection } from '../../types/provider-connections'

export function ProviderShareDialog({
  teamId,
  connection,
  onClose,
  onSaved,
}: {
  teamId: string
  connection: ProviderConnection
  onClose: () => void
  onSaved: () => void
}) {
  const choice = useBoxAccessChoice(connection.access ?? { everyone: false, userIds: [] })
  const [saving, setSaving] = useState(false)

  async function save() {
    setSaving(true)
    try {
      await api.atlasUpdateProviderConnectionAccess(teamId, connection.connectionId, {
        ...choice.payload(),
        managerIds: connection.access?.managerIds ?? [],
      })
      toast.success(t('Provider sharing updated'))
      onSaved()
      onClose()
    } catch (error) {
      toast.apiError(t('Could not update provider access'), error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Share {name}', { name: connection.label })}
      description={t('Choose which team members can run tasks and routines using this provider.')}
      width={540}
      footer={
        <div className="flex justify-end gap-2 px-5 py-3">
          <Button size="sm" variant="secondary" disabled={saving} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={saving} onClick={() => void save()}>
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 p-5">
        <BoxAccessFields teamId={teamId} ownerUserId={connection.ownerId} choice={choice} />
        {connection.billingMode === 'subscription' && (
          <p className="rounded-lg border border-line-control bg-surface-sunken px-3 py-2 text-[12px] text-secondary">
            {t(
              'Shared subscription connections share provider rate limits across authorized team members. You are responsible for compliance with your AI provider’s Terms of Service. Ngertiin never silently falls back to another connection when rate-limited.',
            )}
          </p>
        )}
      </div>
    </Modal>
  )
}

export function EditProviderDialog({
  teamId,
  connection,
  onClose,
  onSaved,
}: {
  teamId: string
  connection: ProviderConnection
  onClose: () => void
  onSaved: () => void
}) {
  const [label, setLabel] = useState(connection.label)
  const [allowedModels, setAllowedModels] = useState(
    connection.limits?.allowedModels?.join(', ') ?? '',
  )
  const [apiKey, setApiKey] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(e: React.SyntheticEvent) {
    e.preventDefault()
    if (!label.trim()) return
    const models = allowedModels
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)

    setSaving(true)
    try {
      await api.atlasUpdateProviderConnection(teamId, connection.connectionId, {
        label: label.trim(),
        limits: models.length ? { ...connection.limits, allowedModels: models } : null,
        ...(connection.billingMode === 'api_key' && apiKey.trim()
          ? { apiKey: apiKey.trim() }
          : {}),
      })
      toast.success(t('Provider updated'))
      onSaved()
      onClose()
    } catch (error) {
      toast.apiError(t('Could not update provider'), error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={t('Edit {name}', { name: connection.label })}
      width={480}
      footer={
        <div className="flex justify-end gap-2 px-5 py-3">
          <Button size="sm" variant="secondary" disabled={saving} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button size="sm" disabled={saving || !label.trim()} onClick={(e) => void save(e)}>
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </div>
      }
    >
      <form className="space-y-4 p-5" onSubmit={(e) => void save(e)}>
        <Field label={t('Display name')}>
          <input
            type="text"
            maxLength={120}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className={inputClasses}
          />
        </Field>
        <Field label={t('Allowed models (optional)')}>
          <input
            type="text"
            value={allowedModels}
            placeholder="gpt-5.4, claude-sonnet-4-6"
            onChange={(e) => setAllowedModels(e.target.value)}
            className={inputClasses}
          />
        </Field>
        {connection.billingMode === 'api_key' && (
          <Field
            label={t('Rotate API key (optional)')}
            hint={t('Leave blank to keep the existing encrypted API key.')}
          >
            <input
              type="password"
              autoComplete="off"
              value={apiKey}
              placeholder={t('New API key')}
              onChange={(e) => setApiKey(e.target.value)}
              className={inputClasses}
            />
          </Field>
        )}
      </form>
    </Modal>
  )
}
