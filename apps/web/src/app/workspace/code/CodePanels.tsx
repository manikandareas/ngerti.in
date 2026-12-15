import { clsx } from 'clsx'
import { useState } from 'react'
import { createPortal } from 'react-dom'

import { CodeDetails } from '../../../components/code/CodeDetails'
import { CodeTabStrip } from '../../../components/code/CodeTabStrip'
import { CodeTerminal } from '../../../components/code/CodeTerminal'
import { PanelBottom, Laptop, GitBranch, Folder, GitFork } from '../../../components/code/icons'
import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import { t } from '../../../i18n'

import { bindingHint } from './codeBindings'
import { CodeLauncher, CodePanelMenu } from './CodeLauncher'
import { CodePanelBar } from './CodePanelBar'
import { CodeTabBody } from './CodeTabBody'
import { MIN_TOOL_WIDTH } from './codeTabs'
import { usePanelNavigation } from './usePanelNavigation'
import { usePanelShortcuts } from './usePanelShortcuts'
import { usePanelView } from './usePanelView'

import type { CodePanelProps } from './usePanelView'

export type { CodePanelActions } from './usePanelView'

export function CodePanels(input: CodePanelProps) {
  const view = usePanelView(input)
  const navigation = usePanelNavigation(input, view)
  const controller = { input, view, navigation }

  usePanelShortcuts(controller)
  const { status, ws, teamId, task, projectId, drawer } = controller.input
  const {
    terminal,
    panel,
    root,
    size,
    launcher,
    closed,
    dirty,
    narrow,
    maxWidth,
    corner,
    wide,
    overlay,
    cover,
    canBrowse,
    retention,
    retained,
    ready,
    layout,
    repositories,
    repository,
    repo,
    shared,
    update,
    hide,
  } = controller.view
  const { browser, choose, close, reopen, attach, attachReference, openTerminal, closeTerminal } =
    controller.navigation
  const [dragSize, setDragSize] = useState<{ vertical: boolean; value: number } | null>(null)
  const maxHeight = Math.max(120, size.height - 176)
  const width = Math.min(dragSize?.vertical === true ? dragSize.value : panel.width, maxWidth)
  const height = Math.min(dragSize?.vertical === false ? dragSize.value : panel.height, maxHeight)
  const resize = (vertical: boolean) => {
    const value = vertical ? width : height
    const min = vertical ? MIN_TOOL_WIDTH : 120
    const max = vertical ? maxWidth : maxHeight
    const clamp = (amount: number) => Math.min(max, Math.max(min, amount))
    const adjust = (amount: number) => update(vertical ? { width: clamp(amount) } : { height: clamp(amount) })

    return (
      <div
        role="separator"
        aria-label={vertical ? t('Workspace width') : t('Terminal height')}
        tabIndex={0}
        aria-orientation={vertical ? 'vertical' : 'horizontal'}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        className={clsx(
          'absolute z-20 touch-none hover:bg-state-selected focus-visible:bg-state-selected',
          vertical
            ? 'inset-y-0 -left-1 w-2 cursor-col-resize'
            : 'inset-x-0 -top-1 h-2 cursor-row-resize',
        )}
        onKeyDown={(event) => {
          if (['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'].includes(event.key)) {
            event.preventDefault()
            adjust(value + (['ArrowLeft', 'ArrowUp'].includes(event.key) ? 24 : -24))
          }
        }}
        onDoubleClick={() => adjust(vertical ? 480 : 255)}
        onPointerDown={(event) => {
          const handle = event.currentTarget
          const origin = vertical ? event.clientX : event.clientY
          let latest = value
          let frame: number | undefined

          handle.setPointerCapture(event.pointerId)
          handle.onpointermove = (e) => {
            latest = clamp(value + origin - (vertical ? e.clientX : e.clientY))
            if (frame !== undefined) return
            frame = window.requestAnimationFrame(() => {
              frame = undefined
              setDragSize({ vertical, value: latest })
            })
          }
          handle.onlostpointercapture = () => {
            if (frame !== undefined) window.cancelAnimationFrame(frame)
            handle.onpointermove = null
            handle.onlostpointercapture = null
            setDragSize(null)
            adjust(latest)
          }
        }}
      />
    )
  }
  const worktree =
    retention.data?.managed || (view.project && view.project.rootPath !== input.binding.path)
  const details = panel.details && wide && !panel.visible
  const card = (
    <CodeDetails
      {...shared}
      retention={retention.data}
      attach={attachReference}
      status={status}
      terminals={terminal.terms}
      openBrowser={browser}
      tools={view.tools}
      git={repo}
      projectId={projectId}
      task={task}
      retained={retained}
      ready={ready}
      repositories={repositories}
      repository={repository}
      onRepository={(repository) => update({ repository })}
      open={choose}
      onLink={(url) => ws.stableOpenSessionResource(url, true)}
      onSession={(id) => ws.workspaceActions.selectSession(id, { teamId })}
      canFork={!ws.selectedSessionReadOnly}
      onRetry={() => {
        void retention.refetch()
        void layout.refetch()
      }}
      error={retention.isError || layout.isError}
    />
  )
  const draw =
    terminal.open &&
    !retained &&
    ready &&
    !panel.tabs.some(
      (row) => row.resource.kind === 'terminal' && row.resource.terminalId === terminal.selected,
    )

  return (
    <>
      <CodePanelBar controller={controller} details={details} draw={draw} card={card} />
      {input.contextBar &&
        ready &&
        createPortal(
          <>
            <Button
              variant="plain"
              className="code-context-button code-device-control"
              title={view.label}
              aria-label={t('Device details')}
              onClick={() => choose({ kind: 'usage' })}
            >
              <Laptop />
              <span className="truncate">{view.label}</span>
            </Button>
            {!retained && (
              <Button
                variant="plain"
                className="code-context-button code-workspace-control"
                title={input.binding.path}
                aria-label={t('Open workspace files')}
                onClick={() => choose({ kind: 'files' })}
              >
                {worktree ? <GitFork /> : <Folder />}
                <span className="truncate">{worktree ? t('Worktree') : t('Local')}</span>
              </Button>
            )}
            {repo && !retained && (
              <Button
                variant="plain"
                className="code-context-button max-w-60"
                title={repo.branch || t('Detached HEAD')}
                aria-label={t('Open Git')}
                onClick={() => choose({ kind: 'git', repository })}
              >
                <GitBranch />
                <span className="truncate">{repo.branch || t('Detached HEAD')}</span>
              </Button>
            )}
          </>,
          input.contextBar,
        )}
      {draw &&
        drawer &&
        createPortal(
          <div
            style={{ height }}
            className="relative flex min-h-0 shrink-0 border-t border-line-control bg-surface"
          >
            {resize(false)}
            <CodeTerminal
              {...shared}
              openBrowser={canBrowse ? browser : undefined}
              terminal={terminal}
              attach={attach}
              move={openTerminal}
              close={closeTerminal}
            />
          </div>,
          drawer,
        )}
      {details && (
        <aside
          data-code-details
          style={draw ? { maxHeight: `calc(100% - ${height + 64}px)` } : undefined}
          aria-label={t('Task details')}
          className="absolute right-3 top-[3.25rem] z-10 w-[17.5rem] overflow-y-auto rounded-2xl border border-line-control/60 bg-surface-raised text-secondary scrollbar-thin"
        >
          {card}
        </aside>
      )}
      <div
        ref={root}
        data-code-panel
        className={clsx(
          'min-h-0 min-w-0 shrink-0 flex-col bg-surface',
          panel.visible ? 'flex' : 'hidden',
          cover
            ? 'absolute inset-0 z-30'
            : overlay
              ? 'absolute bottom-4 right-4 z-30 h-[70%] rounded-xl border border-line-control shadow-xl'
              : 'relative border-l border-line-control/60',
        )}
        style={cover ? undefined : { width }}
      >
        {!cover && resize(true)}
        <CodeTabStrip
          panel={panel}
          terminal={
            !cover &&
            ready &&
            !retained &&
            (view.canUseTerminal || Boolean(terminal.terms.length)) && (
              <IconButton
                label={t('Terminal')}
                icon={<PanelBottom />}
                shortcut={view.bindings.terminal ? bindingHint(view.bindings.terminal) : undefined}
                aria-expanded={draw}
                className={draw ? 'bg-state-selected text-primary' : undefined}
                onClick={navigation.toggleTerminal}
              />
            )
          }
          narrow={narrow}
          corner={corner}
          dirty={dirty}
          canReopen={Boolean(closed.length)}
          update={update}
          addMenu={<CodePanelMenu view={view} navigation={navigation} />}
          hide={hide}
          close={close}
          reopen={reopen}
        />
        {!ready &&
        !panel.tabs.some((tab) => tab.id === panel.active && tab.resource.kind === 'usage') ? (
          <div className="p-4 text-sm text-secondary">
            {retention.isError ? (
              <Button variant="plain" type="button" onClick={() => void retention.refetch()}>
                {t('Checkout unavailable. Retry')}
              </Button>
            ) : (
              t('Checking workspace…')
            )}
          </div>
        ) : (
          <>
            {launcher && <CodeLauncher view={view} navigation={navigation} />}
            {panel.tabs.map((tab) => (
              <CodeTabBody key={tab.id} controller={controller} tab={tab} />
            ))}
          </>
        )}
      </div>
    </>
  )
}
