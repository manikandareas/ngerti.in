import { clsx } from 'clsx'
import { useState } from 'react'

import { WorkspaceChanges } from '../../../components/agent/summary/WorkspaceChanges'
import { WorkspaceFiles } from '../../../components/agent/summary/WorkspaceFiles'
import { CodeBrowser } from '../../../components/code/browser/CodeBrowser'
import { endPreview } from '../../../components/code/browser/previewArtifacts'
import { CodeFile } from '../../../components/code/CodeFile'
import { SideBoundary } from '../../../components/code/CodeSideChat'
import { addToSideDraft } from '../../../components/code/sideDraft'
import { Button } from '../../../components/ui/button'
import { WorkspaceTabContext } from '../../../hooks/useWorkspaceTab'
import { t } from '../../../i18n'
import { ConversationDesktop } from '../../../views/DesktopView'

import { checkoutPath } from './codeTabs'
import { CodeTabTools } from './CodeTabTools'

import type { CodeTab } from './codeTabs'
import type { CodePanelController } from './usePanelNavigation'

export function CodeTabBody({
  controller,
  tab,
}: {
  controller: CodePanelController
  tab: CodeTab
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
  const visible = tab.id === panel.active && panel.visible && !launcher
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
    resource.kind === 'browser' ||
    resource.kind === 'device' ||
    resource.kind === 'terminal' ||
    resource.kind === 'side'
  const isExplorer = resource.kind === 'files' || resource.kind === 'search'

  // Restoring a large layout should not start a query or mount an editor for every saved tab.
  if (visible && !visited) setVisited(true)
  if (!visible && (!visited || (!isFile && !isExplorer && resource.kind !== 'diff'))) return null
  if (retained && resource.kind !== 'diff' && resource.kind !== 'usage')
    return visible ? (
      <div key={tab.id} className="p-4 text-xs text-secondary">
        {t('This checkout is no longer available. Open a recorded diff to review the task.')}
      </div>
    ) : null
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
          <CodeFile
            {...current}
            active={visible}
            tab={tab}
            path={resource.path}
            editKey={scope + tab.id}
            attach={quote}
            onChange={(value) => mark(tab.id, value)}
            onScroll={scroll}
          />
        )}
        {resource.kind === 'diff' && (
          <WorkspaceChanges
            key={tab.reveal ?? 0}
            {...current}
            retained={!source && retained}
            workspaceId={current.binding.workspaceId}
            workspacePath={current.binding.path}
            initialHunk={tab.hunk}
            onHunk={(hunk) => changeTab({ hunk })}
            active={visible}
            initial={tab.diff ?? resource.selection}
            onSelection={(diff, runAt) => changeTab({ diff, runAt })}
            repository={resource.selection.repository}
            inline
            onOpenFile={reveal}
            onQuote={quote}
          />
        )}
      </>
    )
  }

  return (
    <div
      key={tab.id}
      role="tabpanel"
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
      )}
      {resource.kind === 'device' && (
        <div data-code-device className="flex min-h-0 flex-1 flex-col overflow-auto">
          {deviceAvailable && active ? (
            <WorkspaceTabContext.Provider
              value={{
                tabId: scope + tab.id,
                conversationId: sessionId,
                isActive: active,
                refreshKey: 0,
                pollTick: 0,
              }}
            >
              <ConversationDesktop
                key={sessionId}
                teamId={teamId}
                sessionId={sessionId}
                computerName={label}
                onDisconnect={() => controller.navigation.close([tab.id])}
              />
            </WorkspaceTabContext.Provider>
          ) : (
            <p className="p-3 text-xs text-tertiary">
              {t('Desktop control is unavailable on this Computer.')}
            </p>
          )}
        </div>
      )}
      {isExplorer && (
        <WorkspaceFiles
          key={tab.reveal ?? 0}
          {...shared}
          searchScope={scope + tab.id}
          initialSearch={tab.searchText}
          fullPane
          active={visible}
          initialFolder={tab.folder}
          onFolder={(folder) => changeTab({ folder })}
          contentSearch={resource.kind === 'search'}
          onOpenFile={file}
          onReference={attach}
        />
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
