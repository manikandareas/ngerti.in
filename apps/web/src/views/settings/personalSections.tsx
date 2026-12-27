import clsx from 'clsx'
import { Sun as SunIcon, Moon as MoonIcon, Monitor as MonitorIcon } from 'lucide-react'
import { useEffect, useState } from 'react'

import { api } from '../../api'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { UiIcon } from '../../components/ui/ui-icon'
import { useTheme } from '../../hooks/useTheme'
import { LOCALES, locale, setLocale, t } from '../../i18n'
import { isMac } from '../../lib/platform'
import { usesWorkspaceClient } from '../../workspace-client'
import { workspaceDesktopBridge } from '../../workspace-oauth'

import APP_ICONS from './appIcons.json'
import { SettingsGroup, SettingsRow } from './shared'

import type { ThemePreference } from '../../hooks/useTheme'
import type { LucideIcon } from 'lucide-react'

const THEME_OPTIONS: { value: ThemePreference; label: string; icon: LucideIcon }[] = [
  { value: 'system', label: t('System'), icon: MonitorIcon },
  { value: 'light', label: t('Light'), icon: SunIcon },
  { value: 'dark', label: t('Dark'), icon: MoonIcon },
]

function AppIconPicker() {
  const [selected, setSelected] = useState<string>()
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let mounted = true

    void api
      .appGetAppIcon()
      .then((icon) => {
        if (mounted) setSelected(icon)
      })
      .catch(() => {})

    return () => {
      mounted = false
    }
  }, [])

  const choose = async (id: string) => {
    setSaving(true)
    try {
      await api.appSetAppIcon(id)
      setSelected(id)
    } catch (e: unknown) {
      toast.apiError(t('Could not change the app icon'), e)
    } finally {
      setSaving(false)
    }
  }

  return (
    <SettingsRow
      stacked
      label={t('App icon')}
      description={
        isMac
          ? t('Shown in the Dock while Ngertiin runs.')
          : t('Used by the running window where supported. Pinned shortcuts keep their original icon.')
      }
    >
      <div className="grid w-full grid-cols-8 gap-2" role="group" aria-label={t('App icon')}>
        {APP_ICONS.map(({ id, name }) => (
          <button
            key={id}
            type="button"
            title={name}
            aria-label={name}
            aria-pressed={selected === id}
            disabled={saving || selected === undefined}
            onClick={() => void choose(id)}
            className={clsx(
              'aspect-square rounded-xl border-2 transition-colors',
              selected === id
                ? 'border-line-active bg-state-selected'
                : 'border-transparent hover:bg-state-hover',
            )}
          >
            <img
              src={`/app-icons/${id}.png?v=ngertiin-3`}
              alt=""
              className="w-full h-full"
              draggable={false}
            />
          </button>
        ))}
      </div>
    </SettingsRow>
  )
}

export function AppearanceSection() {
  const { preference, setPreference } = useTheme()

  return (
    <div>
      <SettingsGroup>
        <SettingsRow label={t('Theme')} description={t('Follow the system, or keep one look.')}>
          <div
            role="radiogroup"
            aria-label={t('Theme')}
            className="flex h-8 items-center gap-0.5 rounded-lg bg-surface-sunken p-0.5"
          >
            {THEME_OPTIONS.map((option) => {
              const active = preference === option.value

              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setPreference(option.value)}
                  className={clsx(
                    'flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium transition-colors',
                    active
                      ? 'bg-surface-raised text-main shadow-[0_0_0_1px_rgb(var(--color-line-control))]'
                      : 'text-tertiary hover:text-main',
                  )}
                >
                  <UiIcon size={14} icon={option.icon} className="h-3.5 w-3.5" />
                  {option.label}
                </button>
              )
            })}
          </div>
        </SettingsRow>
        <SettingsRow
          label={t('Language')}
          description={t('Used for menus and messages in the app.')}
        >
          <AppSelect
            value={locale}
            onValueChange={(next) => setLocale(next as typeof locale)}
            options={LOCALES.map((l) => ({ value: l.code, label: l.name }))}
            ariaLabel={t('Language')}
            size="sm"
            triggerClassName="w-[200px]"
          />
        </SettingsRow>
        {(usesWorkspaceClient ? workspaceDesktopBridge()?.appIcon : isMac) && <AppIconPicker />}
      </SettingsGroup>
    </div>
  )
}
