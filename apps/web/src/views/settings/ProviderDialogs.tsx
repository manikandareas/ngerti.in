import { useState } from 'react'

import { api } from '../../api'
import { RuntimeModal } from '../../components/runtime/RuntimeModal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { BoxAccessFields } from './BoxAccessFields'
import { ModelDiscovery, ModelRestrictions, ProviderMark } from './ProviderFields'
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
    <RuntimeModal
      scene="team"
      open
      onClose={onClose}
      title={t('Share {name}', { name: connection.label })}
      description={t('Choose who can use this key for tasks and routines.')}
      width={500}
      headerLeading={<ProviderMark provider={connection.provider} />}
      headerDivider={false}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 px-5 pb-5 pt-3">
          <Button variant="ghost" disabled={saving} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button className="min-h-10 grow" disabled={saving} onClick={() => void save()}>
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 px-5 py-3">
        <BoxAccessFields teamId={teamId} ownerUserId={connection.ownerId} choice={choice} />
      </div>
    </RuntimeModal>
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

  const custom = connection.provider === 'custom-openai'
  const [baseUrl, setBaseUrl] = useState(connection.baseUrl ?? '')
  const changedUrl = custom && baseUrl.trim() !== connection.baseUrl
  const missingModels =
    custom &&
    (!baseUrl.trim() ||
      (changedUrl && !apiKey.trim()) ||
      !allowedModels.split(',').some((v) => v.trim()))

  async function save(e: React.SyntheticEvent) {
    e.preventDefault()
    if (!label.trim() || missingModels) return
    const models = allowedModels
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)

    setSaving(true)
    try {
      await api.atlasUpdateProviderConnection(teamId, connection.connectionId, {
        label: label.trim(),
        ...(changedUrl ? { baseUrl: baseUrl.trim() } : {}),
        limits: models.length ? { ...connection.limits, allowedModels: models } : null,
        ...(connection.billingMode === 'api_key' && apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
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
    <RuntimeModal
      scene="key"
      open
      onClose={onClose}
      title={t('Edit {name}', { name: connection.label })}
      width={500}
      headerLeading={<ProviderMark provider={connection.provider} />}
      headerDivider={false}
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 px-5 pb-5 pt-3">
          <Button variant="ghost" disabled={saving} onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button
            className="min-h-10 grow"
            disabled={saving || !label.trim() || missingModels}
            type="submit"
            form="edit-provider"
          >
            {saving ? t('Saving…') : t('Save')}
          </Button>
        </div>
      }
    >
      <form id="edit-provider" className="space-y-4 px-5 py-3" onSubmit={(e) => void save(e)}>
        <Field label={t('Display name')}>
          <input
            type="text"
            maxLength={120}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className={inputClasses}
          />
        </Field>
        {custom && (
          <Field label={t('API base URL')} hint={t('Enter a new key when changing the URL.')}>
            <input
              type="url"
              required
              value={baseUrl}
              className={inputClasses}
              onChange={(e) => setBaseUrl(e.target.value)}
            />
          </Field>
        )}
        {connection.billingMode === 'api_key' && (
          <Field
            label={changedUrl ? t('New API key') : t('Replace API key (optional)')}
            hint={changedUrl ? t('API key required') : t('Leave blank to keep the current key.')}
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
        {custom && apiKey.trim() && (
          <ModelDiscovery
            teamId={teamId}
            baseUrl={baseUrl}
            apiKey={apiKey}
            onChange={setAllowedModels}
          />
        )}
        <ModelRestrictions
          provider={connection.provider}
          value={allowedModels}
          onChange={setAllowedModels}
          expanded={Boolean(connection.limits?.allowedModels?.length)}
        />
      </form>
    </RuntimeModal>
  )
}
