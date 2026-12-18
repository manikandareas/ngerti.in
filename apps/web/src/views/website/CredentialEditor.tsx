import { Globe, KeyRound, LockKeyhole, Monitor } from 'lucide-react'
import { useId, useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { Field } from '../settings/shared'
import { inputClasses } from '../settings/styles'

import { usePrivateAccess } from './access'

import { deviceHelp } from './deviceHelp'

import type { WebsiteCredential } from './access'

function destination(text: string) {
  try {
    const url = new URL(text.trim())

    if (
      url.protocol !== 'https:' ||
      url.hostname.endsWith('.') ||
      url.username ||
      url.password ||
      /[\\\p{Cc}\p{Cf}]/u.test(text)
    )
      return

    return { loginUrl: url.origin + url.pathname, hostname: url.hostname }
  } catch {
    return
  }
}

// Only public metadata is editable here. The native prompt owns both login fields.
export function CredentialEditor({
  credential,
  loginUrl,
  onClose,
  onSaved,
}: {
  credential?: WebsiteCredential
  loginUrl?: string
  onClose: () => void
  onSaved?: () => void
}) {
  const form = useId()
  const access = usePrivateAccess()
  const [url, setUrl] = useState(credential?.loginUrl ?? loginUrl ?? '')
  const [name, setName] = useState(credential?.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const target = destination(url)
  const displayName = (name ?? target?.hostname ?? '').trim()
  const ready =
    access?.device.state === 'ready' &&
    (!credential || credential.deviceId === access.device.deviceId)

  async function submit(e: React.SyntheticEvent) {
    e.preventDefault()
    if (busy || !access || !ready || !target || !displayName) return
    setBusy(true)
    setError(undefined)
    const result = await access.save({
      ...(credential ? { id: credential.id, revision: credential.revision } : {}),
      name: displayName,
      loginUrl: target.loginUrl,
    })

    setBusy(false)
    if (result.saved) {
      toast.success(t('Saved in Mac Keychain'))
      onSaved?.()
      onClose()
    } else if (!['cancelled', 'locked', 'computer_use', 'unsupported'].includes(result.state)) {
      setError(
        result.state === 'busy'
          ? t('Finish the current sign-in first.')
          : t('Could not confirm the save. Refresh Credentials before trying again.'),
      )
    }
  }

  return (
    <Modal
      open
      width={456}
      headerLeading={<KeyRound className="mt-0.5 size-4 shrink-0 text-secondary" />}
      description={
        credential
          ? t('Replacing this login cancels existing approvals.')
          : t('Saving a login never approves its use.')
      }
      title={credential ? t('Edit credential') : t('Add credential')}
      onClose={() => {
        if (!busy) onClose()
      }}
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-5 py-3">
          <Button size="sm" variant="secondary" disabled={busy} onClick={onClose}>
            {t('Cancel')}
          </Button>
          {!ready && !busy && access?.device.state !== 'unsupported' ? (
            <Button size="sm" onClick={() => void access?.sync()} type="button">
              {t('Check this Mac')}
            </Button>
          ) : (
            <Button
              size="sm"
              type="submit"
              form={form}
              disabled={!ready || busy || !target || !displayName || displayName.length > 80}
            >
              <LockKeyhole className="size-3.5" />
              {busy ? t('Waiting for Mac…') : t('Continue on Mac')}
            </Button>
          )}
        </div>
      }
    >
      <form
        id={form}
        autoComplete="off"
        onSubmit={(event) => void submit(event)}
        className="space-y-4 p-5"
      >
        <Field label={t('Website URL')}>
          <input
            className={inputClasses}
            autoFocus={!loginUrl}
            readOnly={Boolean(loginUrl)}
            type="url"
            required
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            maxLength={2048}
            placeholder="https://example.com/login"
          />
        </Field>
        {url && !target && (
          <p role="alert" className="text-xs text-error">
            {t('Use HTTPS without account information in the URL.')}
          </p>
        )}
        {target && (
          <div className="flex items-start gap-1.5 text-xs text-secondary">
            <Globe className="mt-0.5 size-3.5 shrink-0" />
            <span>
              {t('Destination')} ·{' '}
              <bdi className="break-all" dir="ltr">
                {target.loginUrl}
              </bdi>
            </span>
          </div>
        )}
        <Field label={t('Display name')}>
          <input
            className={inputClasses}
            required
            maxLength={80}
            autoFocus={Boolean(loginUrl)}
            value={name ?? target?.hostname ?? ''}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <div className="flex gap-3 rounded-[10px] bg-surface-sunken p-3 text-[13px]">
          <Monitor className="mt-0.5 size-4 shrink-0 text-secondary" />
          <div>
            <p className="font-medium">{t('Mac Keychain')}</p>
            <p className="mt-1 text-xs leading-relaxed text-secondary">
              {ready
                ? t('Enter your username and password in the secure dialog on your Mac.')
                : deviceHelp(access?.device.state)}
            </p>
            {ready && target && (
              <p
                className="mt-2 border-t border-line-control/60 pt-2 text-xs leading-relaxed text-secondary"
                role="status"
              >
                {target.loginUrl === access?.device.protectedUrl
                  ? t('This Mac can sign in after you approve each request.')
                  : t('Automatic sign-in is unavailable for this address on this Mac.')}
              </p>
            )}
          </div>
        </div>
        {error && (
          <p role="alert" className="text-xs text-error">
            {error}
          </p>
        )}
      </form>
    </Modal>
  )
}
