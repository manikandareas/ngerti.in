import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { atlasErrorInfo } from '../../../host/atlas/error'
import { useWorkspacePane } from '../../app/workspace/WorkspacePaneContext'
import { t } from '../../i18n'
import { configureGithubItem, workspaceLinks } from '../../lib/projectGithub'
import { workspaceQueryKey } from '../../lib/projectWorkspace'
import { applyChange } from '../channels/agentChanges'
import { Modal } from '../Modal'
import { Empty } from '../secondary-sidebar/rows'
import { AppAlertDialog } from '../ui/alert-dialog'
import { Button } from '../ui/button'
import { IconButton } from '../ui/icon-button'

import { GitHubPicker } from './GitHubPicker'
import { ArrowUpRight, GitPullRequest, Link, Plus, RefreshCw } from './icons'
import { LinkedGithubItem } from './LinkedGithubItem'

import type { CodeResource } from '../../app/workspace/code/codeTabs'
import type { GithubLink, LinkList, WatchMode } from '../../lib/projectGithub'

type Props = {
  teamId: string
  sessionId: string
  repository?: string
  active?: boolean
  open: (resource: CodeResource) => void
  onLink: (url: string) => void
  start: (url: string) => void
  projectName: string
}

export function CodeGithubLinks(props: Props) {
  const { teamId, sessionId, repository } = props
  const pane = useWorkspacePane()
  const active = props.active ?? pane?.active ?? true
  const links = useQuery({
    queryKey: [...workspaceQueryKey(teamId, sessionId), 'links', repository],
    queryFn: () => workspaceLinks(teamId, sessionId, repository),
    retry: false,
    refetchInterval: active ? 30_000 : false,
  })

  if (links.isError)
    return (
      <Empty
        icon={<Link />}
        title={t('Linked items unavailable')}
        note={atlasErrorInfo(links.error).message}
      >
        <Button size="sm" variant="secondary" onClick={() => void links.refetch()}>
          {t('Retry')}
        </Button>
      </Empty>
    )
  if (!links.data)
    return (
      <p role="status" className="p-3 text-xs text-tertiary">
        {t('Checking connected accounts…')}
      </p>
    )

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
  const [picking, setPicking] = useState(false)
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
    void client.invalidateQueries({
      queryKey: workspaceQueryKey(teamId, sessionId),
      predicate: ({ queryKey }) =>
        queryKey[3] === 'links' ||
        queryKey[3] === 'github' ||
        (queryKey[3] === 'binding' && queryKey[5] === 'pulls'),
    })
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

  const groups = [
    { title: t('Issues'), items: data.resources.filter((item) => item.kind === 'issue') },
    { title: t('Pull requests'), items: data.resources.filter((item) => !item.kind) },
  ]
  const canLink = Boolean(data.remotes.length && data.installations.length)
  const note = !data.remotes.length
    ? t('This checkout has no GitHub remote.')
    : !data.installations.length
      ? t('Select a GitHub connection in task credentials to browse this repository.')
      : t('Link a pull request or issue to follow it from this task.')
  const add = (
    <Button size="sm" variant="secondary" onClick={() => setPicking(true)} disabled={busy}>
      <Plus size={14} />
      {t('Link item')}
    </Button>
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs text-secondary">
      <div className="code-panel-toolbar">
        <Button
          variant="plain"
          className="flex h-7 min-w-0 items-center gap-1.5 rounded-md px-1.5 hover:bg-state-hover"
          onClick={() => open({ kind: 'pulls', repository })}
        >
          <GitPullRequest size={14} />
          <span className="truncate">{t('Branch pull requests')}</span>
          <ArrowUpRight size={12} />
        </Button>
        <span className="flex-1" />
        <IconButton
          size="sm"
          label={t('Refresh linked items')}
          icon={<RefreshCw />}
          disabled={busy}
          onClick={refresh}
        />
      </div>
      {!picking && busy && (
        <p role="status" className="px-3 py-1">
          {t('Checking GitHub…')}
        </p>
      )}
      {!picking && error && (
        <p role="alert" className="px-3 py-1 text-status-danger">
          {error}
        </p>
      )}
      {!data.resources.length ? (
        <Empty icon={<Link />} title={t('No linked items')} note={note}>
          {canLink && add}
        </Empty>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-1.5 scrollbar-thin">
            {groups.map(({ title, items }) =>
              items.length ? (
                <section
                  key={title}
                  aria-label={title}
                  className="mb-2 border-t border-line-control/60 pt-2 first:border-0 first:pt-0"
                >
                  <h3 className="px-2 py-1 font-medium text-tertiary">{title}</h3>
                  {items.map((item) => (
                    <LinkedGithubItem
                      key={item.id}
                      item={item}
                      busy={busy}
                      data={data}
                      configure={(mode, relatedTo) => void configure(item, mode, relatedTo)}
                      open={() => {
                        if (item.provider !== 'github' || !item.number) return onLink(item.url)
                        if (item.watch?.changedAt && item.watch.digest !== item.watch.lastSeen)
                          void configure(item, 'seen')
                        open({
                          kind: 'pull',
                          repository,
                          resourceId: item.id,
                          number: item.number,
                          issue: item.kind === 'issue',
                        })
                      }}
                      external={() => onLink(item.url)}
                      start={() => setConfirm({ kind: 'start', url: item.url })}
                      unlink={() => setConfirm({ kind: 'unlink', url: item.url, resource: item })}
                    />
                  ))}
                </section>
              ) : null,
            )}
          </div>
          <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-line-control/60 px-3 py-2 text-tertiary">
            <span className="truncate">
              {canLink ? t('{count} linked', { count: String(data.resources.length) }) : note}
            </span>
            {canLink && add}
          </footer>
        </>
      )}
      {picking && (
        <Modal
          open
          title={t('Link pull request or issue')}
          width={440}
          headerCompact
          closeOnBackdrop={!busy}
          onClose={() => {
            if (!busy) {
              setPicking(false)
              setError('')
            }
          }}
        >
          <div className="grid gap-3 p-4 text-xs text-secondary">
            <GitHubPicker
              key={JSON.stringify([repository, data.remotes, data.installations.map((i) => i.id)])}
              {...{ teamId, sessionId, repository, onLink, data, busy, setError, refresh, run }}
              open={(resource) => {
                setPicking(false)
                open(resource)
              }}
              prepare={(url) => {
                setPicking(false)
                setConfirm({ kind: 'start', url })
              }}
            />
            {busy && <p role="status">{t('Checking GitHub…')}</p>}
            {error && (
              <p role="alert" className="text-status-danger">
                {error}
              </p>
            )}
          </div>
        </Modal>
      )}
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
