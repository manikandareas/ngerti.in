import { useEffect, useState } from 'react'

import { api } from '../api'
import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { setAvatarApiOrigin } from '../lib/avatarUrl'
import { usesWorkspaceClient } from '../workspace-client'
import { workspaceError } from '../workspace-request'

const EXAMPLE_URL = 'http://127.0.0.1:8332'

type Props = {
  inputClassName: string
  onChange: () => void
  onNeedsServer: (needsServer: boolean) => void
}

function isHttpUrl(raw: string) {
  try {
    return ['http:', 'https:'].includes(new URL(raw.trim()).protocol)
  } catch {
    return false
  }
}

/** The sign-in screen's quiet "self-hosted backend" switch. Takes effect immediately. */
export function LoginApiEndpoint({ inputClassName, onChange, onNeedsServer }: Props) {
  const desktop = usesWorkspaceClient
    ? (
        window as Window & {
          ngertiinDesktop?: {
            workspaceServer(action: 'read' | 'save' | 'restart', origin?: string): Promise<Response>
          }
        }
      ).ngertiinDesktop
    : undefined
  const [current, setCurrent] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [value, setValue] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    if (desktop?.workspaceServer) {
      void desktop
        .workspaceServer('read')
        .then(async (response) => {
          if (!response.ok) return
          const { origin } = (await response.json()) as { origin: string }
          if (controller.signal.aborted) return
          setCurrent(origin)
          setEditing(!origin)
          onNeedsServer(!origin)
        })
        .catch(() => {})
    } else if (!usesWorkspaceClient) {
      void api.atlasGetApiUrl().then((origin) => {
        if (!controller.signal.aborted) { setCurrent(origin); setEditing(!origin); onNeedsServer(!origin) }
      })
    }
    return () => controller.abort()
  }, [desktop, onNeedsServer])

  if (current === null) return null
  const custom = Boolean(current)
  const placeholder = EXAMPLE_URL

  async function save(url: string) {
    if (saving) return
    if (!isHttpUrl(url)) {
      toast.error(
        t('Invalid API endpoint'),
        t('Enter a full URL, e.g. {url}', { url: placeholder }),
      )

      return
    }
    setSaving(true)
    let restarting = false
    try {
      if (desktop?.workspaceServer) {
        const response = await desktop.workspaceServer('save', url.trim())
        if (!response.ok) throw await workspaceError(response)
        const { changed } = (await response.json()) as { changed: boolean }
        if (changed) {
          const restart = await desktop.workspaceServer('restart').catch(() => null)
          if (restart && !restart.ok) throw await workspaceError(restart)
          if (!restart) throw new Error(t('Server saved. Reopen Ngertiin to connect.'))
          restarting = true
          return
        }
      } else {
        const next = await api.appSetApiEndpoint(url)
        setAvatarApiOrigin(next)
        setCurrent(next)
      }

      setEditing(false)
      onChange()
    } catch (error) {
      toast.apiError(t('Could not update the server'), error)
    } finally {
      if (!restarting) setSaving(false)
    }
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setValue(custom ? current : '')
          setEditing(true)
        }}
        className="mt-6 text-[12px] text-tertiary hover:text-secondary titlebar-no-drag"
      >
        {custom
          ? t('Server: {host} · Change', { host: new URL(current).host })
          : t('Self-hosted? Set API endpoint')}
      </button>
    )
  }

  return (
    <form
      className="mt-6 w-full flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault()
        void save(value)
      }}
    >
      {!current && <label htmlFor="login-api-endpoint">{t('Server URL')}</label>}
      <input
        id="login-api-endpoint"
        aria-label={t('Server URL')}
        type="url"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        autoFocus
        disabled={saving}
        className={inputClassName}
      />
      <div className="flex items-center gap-2">
        <Button
          type="submit"
          size="sm"
          disabled={!value.trim() || saving}
          className="titlebar-no-drag"
        >
          {saving ? t('Connecting…') : t('Save')}
        </Button>
        {current && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setEditing(false)}
            disabled={saving}
            className="ml-auto titlebar-no-drag"
          >
            {t('Cancel')}
          </Button>
        )}
      </div>
    </form>
  )
}
