import { useState } from 'react'

import { api } from '../../api'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { trustedAvatarURL } from '../../lib/avatarUrl'

import { AvatarPicker } from './AvatarPicker'
import { SectionHeader, SettingsGroup, SettingsRow } from './shared'
import { rowInputClasses } from './styles'

import type { UserInfo } from '../../types'
import type { FormEvent } from 'react'

const USERNAME_PATTERN = /^[a-zA-Z0-9_-]+$/

export function ProfileSection({
  user,
  onSignOut,
  onUserUpdated,
}: {
  user: UserInfo
  onSignOut: () => void
  onUserUpdated: (user: UserInfo) => void
}) {
  const [name, setName] = useState(user.name)
  const [username, setUsername] = useState(user.username)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dirty = name !== user.name || username !== user.username
  const valid = name.trim() !== '' && USERNAME_PATTERN.test(username.trim())

  // Fields save when they lose focus or on Enter, as Linear's do; there is no Save button to miss.
  async function save(event?: FormEvent) {
    event?.preventDefault()
    if (saving || !dirty) return
    if (!valid) {
      setError(t('Enter a name, and a username of letters, numbers, underscores and hyphens.'))

      return
    }
    setSaving(true)
    setError(null)
    try {
      const next = await api.authUpdateProfile({
        name: name.trim(),
        username: username.trim(),
        avatarURL: user.avatarURL ?? '',
      })

      onUserUpdated(next)
      setName(next.name)
      setUsername(next.username)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Could not save profile'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <SectionHeader
        title={t('Profile')}
        description={t('Your account, shared across every team you belong to.')}
      />
      <form onSubmit={(event) => void save(event)}>
        <SettingsGroup>
          <SettingsRow
            label={t('Profile picture')}
            description={t('PNG, JPEG or WebP. Drop an image on the photo.')}
          >
            <AvatarPicker
              userId={user.id}
              inline
              src={trustedAvatarURL(user.avatarURL)}
              name={name || username}
              onUpload={async (image) => onUserUpdated(await api.authUploadAvatar(image))}
              onRemove={async () => onUserUpdated(await api.authRemoveAvatar())}
            />
          </SettingsRow>
          <SettingsRow
            label={t('Email')}
            description={t('Your sign-in email cannot be changed here.')}
          >
            <span className="truncate text-[13px] text-secondary">{user.email}</span>
          </SettingsRow>
          <SettingsRow label={t('Name')} htmlFor="profile-name">
            <input
              id="profile-name"
              className={rowInputClasses}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void save()}
              required
              maxLength={100}
              autoComplete="name"
            />
          </SettingsRow>
          <SettingsRow
            label={t('Username')}
            description={t('Letters, numbers, underscores and hyphens.')}
            htmlFor="profile-username"
          >
            <input
              id="profile-username"
              className={rowInputClasses}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              onBlur={() => void save()}
              required
              minLength={1}
              maxLength={40}
              pattern="[a-zA-Z0-9_-]+"
              autoComplete="username"
            />
          </SettingsRow>
        </SettingsGroup>
        {/* Enter in a field submits the form, which saves it. */}
        <button type="submit" hidden />
        {error && (
          <p role="alert" className="mt-2 text-[12px] text-status-danger">
            {error}
          </p>
        )}
      </form>
      <SettingsGroup title={t('Session')}>
        <SettingsRow label={t('Log out')} description={t('Log out of Ngertiin on this computer.')}>
          <Button type="button" size="sm" variant="secondary" onClick={onSignOut} disabled={saving}>
            {t('Log out')}
          </Button>
        </SettingsRow>
      </SettingsGroup>
    </div>
  )
}
