import { clsx } from 'clsx'
import { lazy, Suspense, useState } from 'react'

import { endPreview } from '../../../components/code/browser/previewArtifacts'
import { SideBoundary } from '../../../components/code/CodeSideChat'
import { addToSideDraft } from '../../../components/code/sideDraft'
import { Button } from '../../../components/ui/button'
import { WorkspaceTabContext } from '../../../hooks/useWorkspaceTab'
import { t } from '../../../i18n'

import { checkoutPath } from './codeTabs'
import { CodeTabTools } from './CodeTabTools'

import type { CodeTab } from './codeTabs'
import type { CodePanelController } from './usePanelNavigation'
import type { ExplorerState } from '../../../components/code/CodeExplorer'

const CodeDiff = lazy(() => import('../../../components/code/CodeDiff').then((m) => ({ default: m.CodeDiff })))
const CodeFile = lazy(() => import('../../../components/code/CodeFile').then((m) => ({ default: m.CodeFile })))
const CodeFileFrame = lazy(() => import('../../../components/code/CodeFileFrame').then((m) => ({ default: m.CodeFileFrame })))
const CodeBrowser = lazy(() => import('../../../components/code/browser/CodeBrowser').then((m) => ({ default: m.CodeBrowser })))
const WorkspaceFiles = lazy(() => import('../../../components/agent/summary/WorkspaceFiles').then((m) => ({ default: m.WorkspaceFiles })))
const ConversationDesktop = lazy(() => import('../../../views/DesktopView').then((m) => ({ default: m.ConversationDesktop })))

export function CodeTabBody({
  controller,
  tab,
  shown,
}: {
  controller: CodePanelController
  tab: CodeTab
  shown: boolean
}) {
  const { teamId, sessionId } = controller.input
  const {
    active,
    scope,
    float,
    label,
    deviceAvailable,
    panel,
    setPanel,
    launcher,
    overlay,
    cover,
    retained,
    shared,
    update,
    focusChat,
    hide,
  } = controller.view
  const { choose, side, file, attach, mark } = controller.navigation
  const resource = tab.resource
  const visible = tab.id === panel.active && shown && !launcher
  const [sideExplorer, setSideExplorer] = useState<ExplorerState>({})
  const [visited, setVisited] = useState(visible)
  const changeTab = (next: Partial<CodeTab>) =>
    setPanel((prev) => ({
      ...prev,
      // An old selection can publish as a new revision is being revealed.
      tabs: prev.tabs.map((row) =>
        row.id === tab.id && row.reveal === tab.reveal ? { ...row, ...next } : row,
      ),
    }))
  const scroll = (value: number) => changeTab({ scroll: value })
  const isFile = resource.kind === 'file'
  const bare =
    isFile ||
    resource.kind === 'diff' ||
    resource.kind === 'files' ||
    resource.kind === 'search' ||
    resource.kind === 'links' ||
    resource.kind === 'pulls' ||
    resource.kind === 'chats' ||
    resource.kind === 'subagents' ||
    resource.kind === 'browser' ||
    resource.kind === 'device' ||
    resource.kind === 'terminal' ||
    resource.kind === 'side'
  const isExplorer = resource.kind === 'files' || resource.kind === 'search'

  // Restoring a large layout should not start a query or mount an editor for every saved tab,
  // and keeping an LRU cap prevents unbounded shadow-DOM/editor memory growth across many files.
  if (visible && !visited) setVisited(true)
  const stayMounted = isFile || isExplorer || resource.kind === 'diff'

  if (!visible && (!visited || !stayMounted || !controller.view.keepMounted(tab.id))) return null
  if (retained && resource.kind !== 'diff' && resource.kind !== 'usage')
    return visible ? (
      <div key={tab.id} className="p-4 text-xs text-secondary">
        {t('This checkout is no longer available. Open a recorded diff to review the task.')}
      </div>
    ) : null
  const explorer = {
    ...shared,
    repository: controller.view.repository,
    git: controller.view.repo,
    memory: controller.view.explorer,
    setMemory: controller.view.setExplorer,
    attach,
    onOpenFile: file,
    onSearch: (searchText: string) => choose({ kind: 'search' }, false, { searchText }),
  }
  const renderCheckout = (current: typeof shared, source?: import('./codeTabs').SideTarget) => {
    const quote = source
      ? (text: string) => {
          addToSideDraft(teamId, source.sessionId, text)
          side(source.sessionId)
        }
      : attach
    const reveal = source
      ? (path: string, line?: number, column?: number, keep = false) => {
          if (checkoutPath(path))
            choose({ kind: 'file', path, target: source }, !keep, { line, column })
        }
      : file

    return (
      <>
        {source && (
          <Button
            variant="plain"
            onClick={() => side(source.sessionId)}
            className="shrink-0 truncate px-3 py-2 text-left text-xs text-secondary hover:underline"
          >
            ← {t('Side chat')} · {current.binding.path}
          </Button>
        )}
        {resource.kind === 'file' && (
          <Suspense fallback={<p className="p-3 text-xs text-tertiary">{t('Opening file…')}</p>}>
            <CodeFile
              {...current}
              explorer={
                source
                  ? {
                      ...current,
                      memory: sideExplorer,
                      setMemory: setSideExplorer,
                      attach: quote,
                      selected: resource.path,
                      onOpenFile: reveal,
                    }
                  : { ...explorer, selected: resource.path }
              }
              active={visible}
              tab={tab}
              path={resource.path}
              editKey={scope + tab.id}
              attach={quote}
              onChange={(value) => mark(tab.id, value)}
              onScroll={scroll}
            />
          </Suspense>
        )}
        {resource.kind === 'diff' && (
          <Suspense fallback={<p className="p-3 text-xs text-tertiary">{t('Reading changes…')}</p>}>
            <CodeDiff
              key={tab.reveal ?? 0}
              {...current}
              retained={!source && retained}
              workspaceId={current.binding.workspaceId}
              workspacePath={current.binding.path}
              initialHunk={tab.hunk}
              onHunk={(hunk) => changeTab({ hunk })}
              active={active && visible}
              initial={tab.diff ?? resource.selection}
              onSelection={(diff, runAt) => changeTab({ diff, runAt })}
              repository={resource.selection.repository}
              onOpenFile={reveal}
              onQuote={quote}
            />
          </Suspense>
        )}
      </>
    )
  }

  return (
    <div
      key={tab.id}
      role="tabpanel"
      data-code-tool={resource.kind}
      data-code-active={visible ? '' : undefined}
      inert={!visible}
      className={clsx(
        'min-h-0 min-w-0 flex-1 flex-col',
        visible ? 'flex' : 'hidden',
        !bare && 'overflow-auto px-3 text-sm text-secondary',
        !isExplorer && !bare && 'py-3',
      )}
      onKeyDown={(e) => {
        if (
          !e.defaultPrevented &&
          !e.nativeEvent.isComposing &&
          e.key === 'Escape' &&
          resource.kind !== 'side'
        ) {
          e.stopPropagation()
          hide()
        }
      }}
    >
      {resource.kind === 'browser' && (
        <Suspense fallback={<p className="p-3 text-xs text-tertiary">{t('Loading…')}</p>}>
          <CodeBrowser
            {...shared}
            active={active && visible}
            tab={resource.tab}
            scope={scope + tab.id}
            profile={resource.profile}
            initial={tab.browserAddress}
            floating={overlay}
            float={() => {
              update({ maximized: false })
              float(overlay ? undefined : tab.id)
            }}
            changeProfile={(profile) => {
              endPreview(scope + tab.id)
              changeTab({ resource: { ...resource, profile }, browserAddress: undefined })
            }}
            attached={() => {
              if (cover) hide()
              focusChat()
            }}
          />
        </Suspense>
      )}
      {resource.kind === 'device' && (
        <div data-code-device className="flex min-h-0 flex-1 flex-col overflow-auto">
          {deviceAvailable && active ? (
            <WorkspaceTabContext.Provider
              value={{ tabId: scope + tab.id, conversationId: sessionId, isActive: active, refreshKey: 0, pollTick: 0 }}
            >
              <Suspense fallback={<p className="p-3 text-xs text-tertiary">{t('Loading…')}</p>}>
                <ConversationDesktop
                  key={sessionId}
                  teamId={teamId}
                  sessionId={sessionId}
                  computerName={label}
                  onDisconnect={() => controller.navigation.close([tab.id])}
                />
              </Suspense>
            </WorkspaceTabContext.Provider>
          ) : (
            <p className="p-3 text-xs text-tertiary">{t('Desktop control is unavailable on this Computer.')}</p>
          )}
        </div>
      )}
      {resource.kind === 'files' && visible && (
        <Suspense fallback={<p className="p-3 text-xs text-tertiary">{t('Loading files…')}</p>}>
          <CodeFileFrame
            active={visible}
            explorer={{ ...explorer, folder: tab.folder, onFolder: (folder) => changeTab({ folder }) }}
          />
        </Suspense>
      )}
      {resource.kind === 'search' && (
        <Suspense fallback={<p className="p-3 text-xs text-tertiary">{t('Loading files…')}</p>}>
          <WorkspaceFiles
            key={tab.reveal ?? 0}
            {...shared}
            searchScope={scope + tab.id}
            initialSearch={tab.searchText}
            fullPane
            active={visible}
            initialFolder={tab.folder}
            onFolder={(folder) => changeTab({ folder })}
            contentSearch
            onOpenFile={file}
            onReference={attach}
          />
        </Suspense>
      )}
      {(resource.kind === 'file' || resource.kind === 'diff') &&
        (resource.target ? (
          <SideBoundary
            teamId={teamId}
            sessionId={resource.target.sessionId}
            expected={resource.target.binding}
          >
            {(row, other) =>
              renderCheckout({ teamId, sessionId: row.sessionId, binding: other }, resource.target)
            }
          </SideBoundary>
        ) : (
          renderCheckout(shared)
        ))}
      <CodeTabTools controller={controller} tab={tab} visible={visible} />
    </div>
  )
}
