import { useEffect, useState } from 'react'

import { api } from '../api'
import { Button } from '../components/ui/button'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { setAvatarApiOrigin } from '../lib/avatarUrl'
import { usesWorkspaceClient } from '../workspace-client'
import { workspaceError } from '../workspace-request'

import { formatServerHost, normalizeServerEndpoint } from './serverEndpoint'

const EXAMPLE_URL = 'https://demo.ngerti.in'

type Props = {
  inputClassName: string
  onChange: () => void
  onNeedsServer: (needsServer: boolean) => void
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
    const normalized = normalizeServerEndpoint(url)

    if (!normalized) {
      toast.error(
        t('Invalid API endpoint'),
        t('Enter a server address, e.g. {url}', { url: placeholder }),
      )

      return
    }
    setSaving(true)
    let restarting = false

    try {
      if (desktop?.workspaceServer) {
        const response = await desktop.workspaceServer('save', normalized)

        if (!response.ok) throw await workspaceError(response)
        const { changed } = (await response.json()) as { changed: boolean }

        if (changed) {
          const restart = await desktop.workspaceServer('restart').catch(() => null)

          if (restart && !restart.ok) throw await workspaceError(restart)
          if (!restart) throw new Error(t('Server saved. Reopen Ngertiin to connect.'))
          restarting = true

          return
        }
        setCurrent(normalized)
      } else {
        const next = await api.appSetApiEndpoint(normalized)

        setAvatarApiOrigin(next)
        setCurrent(next)
      }

      setEditing(false)
      onNeedsServer(false)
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
          ? t('Server: {host} · Change', { host: formatServerHost(current) })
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
      {!current && (
        <label htmlFor="login-api-endpoint" className="text-[13px] font-medium text-main">
          {t('Server URL')}
        </label>
      )}
      <input
        id="login-api-endpoint"
        aria-label={t('Server URL')}
        type="text"
        inputMode="url"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        autoFocus
        disabled={saving}
        className={inputClassName}
      />
      {!current && (
        <p className="text-[12px] leading-relaxed text-tertiary">
          {t('Enter your Ngertiin server address (for example, {url}).', { url: placeholder })}
        </p>
      )}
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
