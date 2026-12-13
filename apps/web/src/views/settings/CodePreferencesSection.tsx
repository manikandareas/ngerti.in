import { KeyboardSettings } from './CodeKeyboardSettings'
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
import { useComputerLabel } from '../../components/code/useComputerLabel'
import { ProjectSettingsButton } from '../../components/sidebar/project-actions'
import { Switch } from '../../components/ui/Switch'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { isMac } from '../../lib/platform'
import { useProjectRegistry } from '../../lib/projectRegistry'
import { SectionHeader, SettingsGroup, SettingsRow } from './shared'
import { StarOff } from '../../components/code/icons'
import { IconButton } from '../../components/ui/icon-button'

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

function ProjectDefaults({ teamId }: { teamId: string }) {
  const computerLabel = useComputerLabel(teamId)
  const { data: projects, isError } = useProjectRegistry(teamId)
  const [filter, setFilter] = useState('')

  if (isError) return <p>{t('Reconnect to check Project settings.')}</p>
  if (!projects?.length) return null
  const visible = projects.filter((p) => !p.archivedAt && !p.unregisteredAt)
  const project = visible.find((p) => p.id === filter) ?? visible[0]

  if (!project) return null

  return (
    <SettingsGroup
      title={t('Project defaults')}
      description={t('An existing Task keeps its own checkout, runtime and connection.')}
    >
      <SettingsRow
        label={t('Project')}
        description={computerLabel(project.computer) + ' · ' + project.rootPath}
      >
        <div className="flex items-center gap-2">
          <AppSelect
            size="sm"
            ariaLabel={t('Project')}
            value={project.id}
            triggerClassName="max-w-56"
            onValueChange={setFilter}
            options={visible.map((p) => ({
              value: p.id,
              label: p.name,
              description: computerLabel(p.computer) + ' · ' + p.rootPath,
            }))}
          />
          <ProjectSettingsButton teamId={teamId} project={project} />
        </div>
      </SettingsRow>
      <SettingsRow
        label={t('New checkout')}
        description={project.settings.workspaceMode ? t('Project') : t('Default')}
      >
        <span className="text-sm">
          {project.settings.workspaceMode === 'worktree' ? t('New worktree') : t('Project folder')}
        </span>
      </SettingsRow>
      <SettingsRow
        label={t('Model')}
        description={project.settings.defaultModel ? t('Project') : t('Selected runtime')}
      >
        <span className="text-sm">{project.settings.defaultModel || t('Inherit')}</span>
      </SettingsRow>
    </SettingsGroup>
  )
}

export function CodePreferencesSection({ teamId }: { teamId?: string }) {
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
      'notifications',
      t('Notifications'),
      [t('Private'), t('Show previews'), t('Off')],
      t('Private hides task names and message text. Allow system notifications in Privacy.'),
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
      <SectionHeader
        title="Code"
        description={t('Device preferences apply to this account on this device.')}
      />
      <AccountSettings />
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
            [
              'suggestions',
              t('Text suggestions'),
              t('Show sample prompts and next-message suggestions.'),
            ],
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
      <SettingsGroup
        title={t('Favorite models')}
        description={t(
          'In the model menu, add the current model to favorites. Favorites appear first when available and never change the selected connection.',
        )}
      >
        {settings.favoriteModels.length ? (
          settings.favoriteModels.map((id) => (
            <SettingsRow key={id} label={id}>
              <IconButton
                size="sm"
                icon={<StarOff />}
                label={t('Remove {model} from favorites', { model: id })}
                onClick={() =>
                  setCodePreferences({
                    favoriteModels: settings.favoriteModels.filter((item) => item !== id),
                  })
                }
              />
            </SettingsRow>
          ))
        ) : (
          <p className="px-3 py-2 text-xs text-tertiary">{t('No favorite models yet.')}</p>
        )}
      </SettingsGroup>
      <KeyboardSettings />
      {teamId && <ProjectDefaults teamId={teamId} />}
    </div>
  )
}
