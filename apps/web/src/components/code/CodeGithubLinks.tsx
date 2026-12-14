import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error'
import { t } from '../../i18n'
import { configureGithubItem, workspaceLinks } from '../../lib/projectGithub'
import { workspaceQueryKey } from '../../lib/projectWorkspace'
import { applyChange } from '../channels/agentChanges'
import { AppAlertDialog } from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { AppSelect } from '../ui/select'

import { GitHubPicker } from './GitHubPicker'

import type { CodeResource } from '../../app/workspace/code/codeTabs'
import type { GithubLink, LinkList, WatchMode } from '../../lib/projectGithub'

type Props = {
  teamId: string
  sessionId: string
  repository?: string
  open: (resource: CodeResource) => void
  onLink: (url: string) => void
  start: (url: string) => void
  projectName: string
}

export function CodeGithubLinks(props: Props) {
  const { teamId, sessionId, repository } = props
  const links = useQuery({
    queryKey: [...workspaceQueryKey(teamId, sessionId), 'links', repository],
    queryFn: () => workspaceLinks(teamId, sessionId, repository),
    retry: false,
    refetchInterval: 30_000,
  })

  if (links.isError) return <p role="alert">{atlasErrorInfo(links.error).message}</p>
  if (!links.data) return <p role="status">{t('Checking connected accounts…')}</p>

  return <LinkListPanel {...props} data={links.data} />
}
function LinkListPanel({
  teamId,
  sessionId,
  repository,
  open,
  onLink,
  start,
  projectName,
  data,
}: Props & { data: LinkList }) {
  const client = useQueryClient()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<{
    kind: 'start' | 'unlink'
    url: string
    resource?: GithubLink
  }>()
  const run = async (execute: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await execute()
    } catch (reason) {
      setError(atlasErrorInfo(reason).message)
    } finally {
      setBusy(false)
    }
  }
  const refresh = () => {
    applyChange(client, { teamId, sessionId })
    void client.invalidateQueries({ queryKey: workspaceQueryKey(teamId, sessionId) })
  }
  const configure = (
    resource: GithubLink,
    mode: WatchMode | 'seen' | 'unlink',
    relatedTo?: string | null,
  ) =>
    run(async () => {
      await configureGithubItem(teamId, sessionId, {
        repository,
        resourceId: resource.id,
        revision: resource.watch?.revision ?? null,
        mode,
        relatedTo,
      })
      refresh()
    })

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <strong className="text-sm text-main">{t('PRs and issues')}</strong>
        <Button variant="secondary" size="sm" onClick={() => open({ kind: 'pulls', repository })}>
          {t('Branch pull requests')}
        </Button>
      </div>
      <GitHubPicker
        key={JSON.stringify([repository, data.remotes, data.installations.map((i) => i.id)])}
        {...{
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
        }}
        prepare={(url) => setConfirm({ kind: 'start', url })}
      />
      {busy && <p role="status">{t('Checking GitHub…')}</p>}
      {error && (
        <p role="alert" className="text-status-danger">
          {error}
        </p>
      )}
      {data.resources.map((item) => {
        const parents = data.resources.filter(
          (other) =>
            other.id !== item.id &&
            other.provider === 'github' &&
            !other.kind &&
            other.repository === item.repository,
        )
        const unread = item.watch?.changedAt && item.watch.digest !== item.watch.lastSeen

        return (
          <div key={item.id} className="grid grid-cols-1 gap-1.5 border-t border-line-control pt-3">
            <Button
              variant="plain"
              className="break-words text-left font-medium text-main hover:underline"
              onClick={() => {
                if (item.provider !== 'github' || !item.number) {
                  onLink(item.url)

                  return
                }
                if (unread) void configure(item, 'seen')
                open({
                  kind: 'pull',
                  repository,
                  resourceId: item.id,
                  number: item.number,
                  issue: item.kind === 'issue',
                })
              }}
            >
              {unread ? '● ' : ''}
              {item.repository} #{item.number} · {item.title}
            </Button>
            <span>
              {item.kind === 'issue' ? t('Issue') : t('Pull request')} · {item.state}{' '}
              {item.headCommit?.slice(0, 8)} {item.health?.replaceAll('_', ' ')}
            </span>
            {item.provider === 'github' && (
              <>
                {item.state === 'open' && (
                  <label className="flex items-center justify-between gap-2">
                    {t('Watch')}
                    <AppSelect
                      size="sm"
                      className="min-w-0"
                      disabled={busy}
                      value={item.watch?.mode ?? 'wake'}
                      onValueChange={(next) => void configure(item, next as WatchMode)}
                      ariaLabel={t('Watch')}
                      options={[
                        { value: 'off', label: t('Off') },
                        { value: 'notify', label: t('Notify me') },
                        { value: 'wake', label: t('Wake task') },
                      ]}
                    />
                  </label>
                )}
                {parents.length > 0 && (
                  <label className="grid grid-cols-1 gap-1">
                    {item.kind === 'issue' ? t('Related pull request') : t('Stacked on')}
                    <AppSelect
                      size="sm"
                      className="min-w-0"
                      disabled={busy}
                      value={item.relatedTo ?? ''}
                      onValueChange={(next) =>
                        void configure(item, item.watch?.mode ?? 'notify', next || null)
                      }
                      ariaLabel={
                        item.kind === 'issue' ? t('Related pull request') : t('Stacked on')
                      }
                      options={[
                        { value: '', label: t('None') },
                        ...parents.map((parent) => ({
                          value: parent.id,
                          label: `#${parent.number} ${parent.title}`,
                        })),
                      ]}
                    />
                  </label>
                )}
              </>
            )}
            <div className="flex flex-wrap gap-1">
              <Button variant="secondary" size="sm" onClick={() => onLink(item.url)}>
                {t('Open externally')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => setConfirm({ kind: 'start', url: item.url })}
              >
                {t('New task')}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => setConfirm({ kind: 'unlink', url: item.url, resource: item })}
              >
                {t('Unlink')}
              </Button>
            </div>
          </div>
        )
      })}
      {confirm && (
        <AppAlertDialog
          open
          title={
            confirm.kind === 'start'
              ? t('Start a new task in {project}?', { project: projectName })
              : t('Unlink and stop watching?')
          }
          description={<span className="break-all">{confirm.url}</span>}
          confirmLabel={confirm.kind === 'start' ? t('Prepare draft') : t('Unlink')}
          onClose={() => setConfirm(undefined)}
          onConfirm={async () => {
            if (confirm.kind === 'start') start(confirm.url)
            else if (confirm.resource) await configure(confirm.resource, 'unlink')
          }}
        />
      )}
    </div>
  )
}
