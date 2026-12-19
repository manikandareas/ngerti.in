import { useEffect, useState } from 'react'

import { api } from '../api'
import { toast } from '../components/ui/toast'
import { t } from '../i18n'
import { setAvatarApiOrigin } from '../lib/avatarUrl'
import { usesWorkspaceClient } from '../workspace-client'
import { workspaceDesktopBridge } from '../workspace-oauth'
import { workspaceError } from '../workspace-request'

import { normalizeServerEndpoint } from './serverEndpoint'

export const EXAMPLE_URL = 'https://demo.ngerti.in'

/** Server discovery, validation and restart for desktop sign-in. */
export function useLoginServer(onChange: () => void) {
  const desktop = usesWorkspaceClient ? workspaceDesktopBridge() : undefined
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
        })
        .catch(() => undefined)
    } else if (!usesWorkspaceClient) {
      void api.atlasGetApiUrl().then((origin) => {
        if (controller.signal.aborted) return
        setCurrent(origin)
        setEditing(!origin)
      })
    }

    return () => controller.abort()
  }, [desktop])

  function edit() {
    setValue(current ?? '')
    setEditing(true)
  }

  async function save() {
    if (saving) return
    const normalized = normalizeServerEndpoint(value)

    if (!normalized) {
      toast.error(
        t('Invalid API endpoint'),
        t('Enter a server address, e.g. {url}', { url: EXAMPLE_URL }),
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
      onChange()
    } catch (error) {
      toast.apiError(t('Could not update the server'), error)
    } finally {
      if (!restarting) setSaving(false)
    }
  }

  return { current, editing, saving, value, setValue, edit, cancel: () => setEditing(false), save }
}
