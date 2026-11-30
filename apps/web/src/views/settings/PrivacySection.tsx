import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { usesWorkspaceClient } from '../../workspace-client'

import { SectionHeader } from './shared'

export function PrivacySection() {
  return usesWorkspaceClient ? <WorkspacePrivacySection /> : <ElectronPrivacySection />
}

function WorkspacePrivacySection() {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function'
      ? Notification.permission
      : 'unsupported',
  )
  const enable = async () => {
    try { setPermission(await Notification.requestPermission()) }
    catch { setPermission('unsupported') }
  }
  return (
    <div>
      <SectionHeader title={t('Privacy')} description={t('Choose what this computer shares with Ngertiin.')} />
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[13px] font-medium text-main">{t('System notifications')}</div>
          <p className="mt-1 text-[12px] text-tertiary">
            {permission === 'granted' ? t('Notification permission is allowed.')
              : permission === 'denied' ? t('Notification permission was denied.')
                : permission === 'unsupported' ? t('System notifications are not available in this client.')
                  : t('Allow notifications when an agent finishes or someone mentions you.')}
          </p>
          <p className="mt-1 text-[12px] text-tertiary">{t('If system notifications cannot be delivered, conversation notices are shown when you return.')}</p>
        </div>
        {permission === 'default' && <Button variant="secondary" size="sm" onClick={() => void enable()}>{t('Allow')}</Button>}
      </div>
      <div className="mt-6 border-t border-line-control pt-4">
        <div className="text-[13px] font-medium text-main">{t('Send crash reports and usage data')}</div>
        <p className="mt-1 text-[12px] text-tertiary">{t('Optional desktop crash and usage reports are not enabled in this workspace client.')}</p>
      </div>
    </div>
  )
}

function ElectronPrivacySection() {
  const [send, setSend] = useState(() => api.sendDiagnostics())
  const [saving, setSaving] = useState(false)

  const save = async (next: boolean) => {
    setSaving(true)
    try {
      setSend(await api.setSendDiagnostics(next))
    } catch (err) {
      toast.apiError(t('Could not save privacy settings'), err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <SectionHeader
        title={t('Privacy')}
        description={t('Choose what this computer shares with Ngertiin.')}
      />
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-[13px] font-medium text-main">
            {t('Send crash reports and usage data')}
          </div>
          <p className="mt-1 text-[12px] text-tertiary">
            {t(
              'Helps us find and fix problems. Crash reports include the app version, system details and a snapshot of what the app was doing when it crashed, which can contain fragments of on-screen content. Usage data covers how features are used. Turning this off stops usage data right away. Crash reports stop being sent after Ngertiin restarts; any sent before then are deleted without being stored. Saved on this computer only.',
            )}
          </p>
        </div>
        <Switch
          label={t('Send crash reports and usage data')}
          checked={send}
          disabled={saving}
          onChange={(next) => void save(next)}
        />
      </div>
    </div>
  )
}
