import { PrivacySection } from './PrivacySection'
import { useQuery } from '@tanstack/react-query'
import { request } from '../../workspace-request'
import { toast } from '../../components/ui/toast'
import { useState } from 'react'
import {
  useCodePreferences,
  codeOptions,
  defaultCodePreferences,
  setCodePreferences,
} from '../../app/workspace/code/codePreferences'
import { Switch } from '../../components/ui/Switch'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { isMac } from '../../lib/platform'
import { SettingsGroup, SettingsRow } from './shared'

function AccountSettings() {
  const [saving, setSaving] = useState(false)
  const preferences = useQuery({
    queryKey: ['code-account-preferences'],
    queryFn: () => request<{ automaticTitles: boolean }>('/auth/me/code'),
    retry: false,
  })
  const save = async (automaticTitles: boolean) => {
    if (saving) return
    setSaving(true)
    try {
      await request('/auth/me/code', 'PATCH', { automaticTitles })
      await preferences.refetch()
    } catch (error) {
      toast.apiError(t('Could not save title preferences'), error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingsGroup
      title={t('Account')}
      description={t('Applies to your Code tasks on all devices.')}
    >
      <SettingsRow
        label={t('Automatic task titles')}
        description={t(
          'Let AI name untitled tasks during a turn. Titles you choose stay in place.',
        )}
      >
        {preferences.data ? (
          <Switch
            label={t('Automatic task titles')}
            checked={preferences.data.automaticTitles}
            disabled={saving}
            onChange={(value) => void save(value)}
          />
        ) : preferences.isError ? (
          <Button size="sm" variant="secondary" onClick={() => void preferences.refetch()}>
            {t('Retry')}
          </Button>
        ) : null}
      </SettingsRow>
    </SettingsGroup>
  )
}

export function CodePreferencesSection() {
  const settings = useCodePreferences()
  const mod = isMac ? '⌘' : 'Ctrl + '
  const fields: [keyof typeof codeOptions, string, string[], string?][] = [
    [
      'send',
      t('Send message'),
      ['Enter', mod + 'Enter'],
      settings.send === 'enter'
        ? t('Use {key} for the opposite action, background start or send and advance.', {
            key: mod + 'Enter',
          })
        : t('Use Enter for the opposite action. Shift + Enter adds a line break.'),
    ],
    ['followUp', t('While working'), [t('Steer when supported'), t('Queue')]],
    [
      'editQueue',
      t('Edit last queued message'),
      [isMac ? '⌥↑' : 'Alt + ↑', mod + (isMac ? '⇧↑' : 'Shift + ↑'), t('Off')],
      t('At the start of the composer. Keeps the current draft.'),
    ],
    ['working', t('Working tasks'), [t('Separate section'), t('Include in Active')]],
    [
      'reading',
      t('Read selection aloud'),
      [t('Off'), t('Slow'), t('Normal'), t('Fast')],
      t('Select text in a task and choose Read aloud. Requires a local voice on this device.'),
    ],
    [
      'activity',
      t('Activity'),
      [t('Normal'), t('Compact'), t('Hide successful steps'), t('Zen')],
      t('Questions and failures always stay visible.'),
    ],
  ]

  return (
    <div>
      <SettingsGroup title={t('Notifications')}>
        <PrivacySection />
        <SettingsRow
          label={t('Message previews')}
          description={t('Private hides task names and message text.')}
        >
          <AppSelect
            ariaLabel={t('Notifications')}
            value={settings.notifications}
            size="sm"
            triggerClassName="w-[200px]"
            options={codeOptions.notifications.map((value, i) => ({
              value,
              label: [t('Private'), t('Show previews'), t('Off')][i]!,
            }))}
            onValueChange={(value) => {
              const notifications = codeOptions.notifications.find((option) => option === value)
              if (notifications) setCodePreferences({ notifications })
            }}
          />
        </SettingsRow>
      </SettingsGroup>
      <SettingsGroup
        title={t('Tasks and messages')}
        actions={
          <button
            type="button"
            className="text-xs text-secondary hover:text-primary"
            onClick={() =>
              setCodePreferences(
                Object.fromEntries(fields.map(([key]) => [key, defaultCodePreferences[key]])),
              )
            }
          >
            {t('Reset')}
          </button>
        }
      >
        {fields.map(([name, label, labels, description]) => (
          <SettingsRow key={name} label={label} description={description}>
            <AppSelect
              ariaLabel={label}
              value={settings[name]}
              size="sm"
              triggerClassName="w-[200px]"
              options={codeOptions[name].map((value, i) => ({ value, label: labels[i]! }))}
              onValueChange={(value) => setCodePreferences({ [name]: value })}
            />
          </SettingsRow>
        ))}
      </SettingsGroup>
      <SettingsGroup title={t('Composer and confirmations')} description={t('On this device')}>
        {(
          [
            ['suggestions', t('Text suggestions'), t('Show suggestions for your next message.')],
            [
              'links',
              t('Prompt link previews'),
              t('Display pasted Ngertiin links as chips. The original URL is preserved.'),
            ],
            ['voice', t('Voice input'), t('Show dictation controls when supported.')],
            [
              'confirmDiscard',
              t('Confirm before discarding a draft'),
              t('You still have five seconds to undo.'),
            ],
          ] as const
        ).map(([name, label, description]) => (
          <SettingsRow key={name} label={label} description={description}>
            <Switch
              label={label}
              checked={settings[name] === codeOptions[name][0]}
              onChange={(value) => setCodePreferences({ [name]: codeOptions[name][value ? 0 : 1] })}
            />
          </SettingsRow>
        ))}
      </SettingsGroup>
      <AccountSettings />
      <details className="mt-8 border-t border-line-control pt-5">
        <summary className="cursor-pointer text-[14px] font-medium">{t('Advanced')}</summary>
        <SettingsGroup
          title={t('Open automatically')}
          description={t(
            'Only for new activity while this Task is in focus and the workspace panel is closed. Your current tool keeps its place.',
          )}
        >
          {(
            [
              ['autoDiff', t('Changes after a turn')],
              ['autoPull', t('Newly linked pull requests')],
              ['autoChild', t('New subagents')],
            ] as const
          ).map(([name, label]) => (
            <SettingsRow key={name} label={label}>
              <Switch
                label={label}
                checked={settings[name] === 'on'}
                onChange={(value) => setCodePreferences({ [name]: value ? 'on' : 'off' })}
              />
            </SettingsRow>
          ))}
        </SettingsGroup>
      </details>
    </div>
  )
}
