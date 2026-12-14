import { useState } from 'react'

import { t } from '../../i18n'
import { githubPicker, linkGithubItem } from '../../lib/projectGithub'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { AppSelect } from '../ui/select'

import type { CodeResource } from '../../app/workspace/code/codeTabs'
import type { LinkChoice, LinkList } from '../../lib/projectGithub'

type Props = {
  teamId: string
  sessionId: string
  repository?: string
  open: (resource: CodeResource) => void
  onLink: (url: string) => void
  start: (url: string) => void
  projectName: string
}
export function GitHubPicker({
  teamId,
  sessionId,
  repository,
  open,
  onLink,
  data,
  busy,
  setError,
  refresh,
  run,
  prepare,
}: Omit<Props, 'projectName' | 'start'> & {
  data: LinkList
  busy: boolean
  setError: (message: string) => void
  refresh: () => void
  run: (execute: () => Promise<void>) => Promise<void>
  prepare: (url: string) => void
}) {
  const [installation, setInstallation] = useState(0)
  const [chosen, setChosen] = useState('')
  const [kind, setKind] = useState<LinkChoice['kind']>('pull')
  const [url, setUrl] = useState('')
  const [browse, setBrowse] = useState<Awaited<ReturnType<typeof githubPicker>>>()
  const remote = data.remotes.includes(chosen)
    ? chosen
    : data.remotes.length === 1
      ? data.remotes[0]
      : ''
  const installationId = data.installations.some((item) => item.id === installation)
    ? installation
    : data.installations.length === 1
      ? data.installations[0].id
      : 0
  const ready = Boolean(remote) && Boolean(installationId)
  const choice = { repository, remote, installationId, kind }
  const link = async (number: number, type: LinkChoice['kind']) => {
    const linked = await linkGithubItem(teamId, sessionId, { ...choice, number, kind: type })

    refresh()
    setUrl('')
    open({ kind: 'pull', repository, number, resourceId: linked.id, issue: type === 'issue' })
  }
  const parse = () => {
    const parsed =
      /^https:\/\/github\.com\/([^/?#]+\/[^/?#]+)\/(issues|pull)\/([1-9]\d*)\/?(?:[?#][^ ]*)?$/i.exec(
        url.trim(),
      )

    if (parsed?.[1].toLowerCase() !== remote.toLowerCase()) {
      setError(t('Paste a GitHub issue or pull request URL for the selected repository.'))

      return
    }
    void run(() => link(Number(parsed[3]), parsed[2] === 'issues' ? 'issue' : 'pull'))
  }

  return (
    <>
      {' '}
      {data.installations.length === 0 ? (
        <p>{t('Select a GitHub connection in task credentials to browse this repository.')}</p>
      ) : !data.remotes.length ? (
        <p>{t('This checkout has no GitHub remote.')}</p>
      ) : (
        <div className="grid min-w-0 grid-cols-1 gap-2">
          <AppSelect
            size="sm"
            className="min-w-0"
            disabled={busy}
            ariaLabel={t('GitHub account')}
            value={String(installationId)}
            onValueChange={(next) => {
              setInstallation(Number(next))
              setBrowse(undefined)
            }}
            options={[
              { value: '0', label: t('Select installation') },
              ...data.installations.map((item) => ({
                value: String(item.id),
                label: `${item.label} · ${item.id}`,
              })),
            ]}
          />
          <AppSelect
            size="sm"
            className="min-w-0"
            disabled={busy}
            ariaLabel={t('GitHub repository')}
            value={remote}
            onValueChange={(next) => {
              setChosen(next)
              setBrowse(undefined)
            }}
            options={[
              { value: '', label: t('Select repository') },
              ...data.remotes.map((value) => ({ value, label: value })),
            ]}
          />
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault()
              parse()
            }}
          >
            <Input
              className="flex-1"
              placeholder={t('GitHub pull request or issue URL')}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
            <Button
              variant="secondary"
              type="submit"
              size="sm"
              disabled={busy || !ready || !url.trim()}
            >
              {t('Link')}
            </Button>
          </form>
          <div className="flex flex-wrap gap-1">
            {(['pull', 'issue'] as const).map((type) => (
              <Button
                key={type}
                size="sm"
                disabled={busy || !ready}
                variant="secondary"
                aria-pressed={Boolean(browse) && kind === type}
                onClick={() =>
                  void run(async () => {
                    setBrowse(undefined)
                    setKind(type)
                    setBrowse(await githubPicker(teamId, sessionId, { ...choice, kind: type }))
                  })
                }
              >
                {type === 'pull' ? t('Browse PRs') : t('Browse issues')}
              </Button>
            ))}
            {browse && (
              <Button variant="secondary" size="sm" onClick={() => setBrowse(undefined)}>
                {t('Hide')}
              </Button>
            )}
          </div>
          {browse && (
            <>
              <p className="text-tertiary">
                {t('Installation permissions')} ·{' '}
                {Object.entries(browse.capabilities)
                  .filter(([, value]) => value === true)
                  .map(([name]) => name)
                  .join(', ')}
              </p>
              <div className="max-h-56 overflow-auto">
                {browse.items.map((item) => (
                  <div key={item.number} className="flex items-center gap-1 py-1">
                    <Button
                      variant="plain"
                      className="min-w-0 flex-1 truncate text-left hover:underline"
                      onClick={() => onLink(item.url)}
                    >
                      #{item.number} {item.title}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => void run(() => link(item.number, item.kind))}
                    >
                      {t('Link')}
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={busy}
                      onClick={() => prepare(item.url)}
                    >
                      {t('New task')}
                    </Button>
                  </div>
                ))}
                {!browse.items.length && <span>{t('No open items')}</span>}
                {browse.truncated && <span>{t('Showing the first page')}</span>}
              </div>
            </>
          )}
        </div>
      )}
    </>
  )
}
