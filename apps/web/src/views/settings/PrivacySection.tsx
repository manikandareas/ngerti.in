import { useCallback, useEffect, useRef, useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { workspaceDesktopBridge } from '../../workspace-oauth'
import { usesWorkspaceClient } from '../../workspace-client'

import { SectionHeader, SettingsGroup, SettingsRow } from './shared'

export function PrivacySection() {
  return usesWorkspaceClient ? <WorkspacePrivacySection /> : <ElectronPrivacySection />
}

function WorkspacePrivacySection() {
  const native = workspaceDesktopBridge()?.notificationPermission
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported' | 'checking'>(
    'checking',
  )
  const revision = useRef(0)
  const check = useCallback(
    async (ask: boolean) => {
      const id = ++revision.current

      if (ask) setPermission('checking')
      try {
        const state = native
          ? await native(ask)
          : typeof Notification === 'undefined' ||
              typeof Notification.requestPermission !== 'function'
            ? 'unsupported'
            : ask
              ? await Notification.requestPermission()
              : Notification.permission

        if (id === revision.current) setPermission(state)
      } catch {
        if (id === revision.current) setPermission('unsupported')
      }
    },
    [native],
  )

  useEffect(() => {
    const refresh = () => void check(false)

    refresh()
    window.addEventListener('focus', refresh)

    return () => {
      revision.current++
      window.removeEventListener('focus', refresh)
    }
  }, [check])

  return (
    <div>
      <SectionHeader
        title={t('Privacy')}
        description={t('Choose what this computer shares with Ngertiin.')}
      />
      <SettingsGroup>
        <SettingsRow
          label={t('System notifications')}
          description={
            <>
              {permission === 'checking'
                ? t('Checking…')
                : permission === 'granted'
                  ? t('Notification permission is allowed.')
                  : permission === 'denied'
                    ? t('Notification permission was denied.')
                    : permission === 'unsupported'
                      ? t('System notifications are not available in this client.')
                      : t(
                          'Allow notifications when an agent finishes or someone mentions you.',
                        )}{' '}
              {t(
                'If system notifications cannot be delivered, conversation notices are shown when you return.',
              )}
            </>
          }
        >
          {permission === 'default' && (
            <Button variant="secondary" size="sm" onClick={() => void check(true)}>
              {t('Allow')}
            </Button>
          )}
        </SettingsRow>
        <SettingsRow
          disabled
          label={t('Send crash reports and usage data')}
          description={t(
            'Optional desktop crash and usage reports are not enabled in this workspace client.',
          )}
        />
      </SettingsGroup>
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
      <SettingsGroup>
        <SettingsRow
          label={t('Send crash reports and usage data')}
          description={t(
            'Helps us find and fix problems. Crash reports include the app version, system details and a snapshot of what the app was doing when it crashed, which can contain fragments of on-screen content. Usage data covers how features are used. Turning this off stops usage data right away. Crash reports stop being sent after Ngertiin restarts; any sent before then are deleted without being stored. Saved on this computer only.',
          )}
        >
          <Switch
            label={t('Send crash reports and usage data')}
            checked={send}
            disabled={saving}
            onChange={(next) => void save(next)}
          />
        </SettingsRow>
      </SettingsGroup>
    </div>
  )
}
