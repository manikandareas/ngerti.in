import { useState } from 'react'
import { t } from '../../i18n'
import { atlasErrorInfo } from '../../../electron/atlas/error.ts'
import { discoverProjectRepositories } from '../../lib/projectRegistry'
import { Button } from '../ui/button'

export function ProjectRepositoriesEditor({
  teamId,
  projectId,
  value,
  onChange,
}: {
  teamId: string
  projectId: string
  value: string
  onChange: (value: string) => void
}) {
  const [discovered, setDiscovered] = useState<Awaited<
    ReturnType<typeof discoverProjectRepositories>
  > | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selected = value
    .split('\n')
    .map((path) => path.trim())
    .filter(Boolean)
  const discover = async () => {
    setBusy(true)
    setError('')
    try {
      setDiscovered(await discoverProjectRepositories(teamId, projectId))
    } catch (err) {
      setError(atlasErrorInfo(err).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid gap-1 border-t border-line-control pt-2 text-xs text-secondary">
      <label>
        {t('Repository folders')}
        <textarea
          aria-label={t('Repository folders')}
          className="mt-1 min-h-14 w-full rounded border border-line-control bg-surface p-2 font-mono"
          placeholder="apps/web\nservices/api"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <p>
        {t(
          'Optional: list up to eight separate Git roots relative to this project, one per line. Leave empty for the original folder. New managed workspaces include only these repositories; other files remain in the original folder. Existing Task bindings stay unchanged.',
        )}
      </p>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        disabled={busy}
        onClick={() => void discover()}
      >
        {busy ? t('Checking computer…') : t('Discover repositories')}
      </Button>
      {discovered && (
        <div className="max-h-36 overflow-auto rounded border border-line-control p-2">
          {discovered.folders.map((path) => (
            <label key={path} className="flex items-center gap-2 py-1">
              <input
                type="checkbox"
                checked={selected.includes(path)}
                onChange={(event) =>
                  onChange(
                    (event.target.checked
                      ? [...selected, path]
                      : selected.filter((item) => item !== path)
                    ).join('\n'),
                  )
                }
              />
              <span className="break-all">{path}</span>
            </label>
          ))}
          {!discovered.folders.length && <p>{t('No nested Git folders found.')}</p>}
          {discovered.truncated && (
            <p>{t('Discovery is bounded. You can enter other repository paths directly.')}</p>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  )
}
