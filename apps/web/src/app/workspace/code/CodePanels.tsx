import { clsx } from 'clsx'
import { X, RotateCcw } from '../../../components/code/icons'
import { createPortal } from 'react-dom'
import { t } from '../../../i18n'
import { CodeTabStrip } from '../../../components/code/CodeTabStrip'
import { resourceIcons, resourceLabel } from '../../../components/code/codeResourceLabels'
import { CodeTerminal } from '../../../components/code/CodeTerminal'
import { CodeDetails } from '../../../components/code/CodeDetails'
import { IconButton } from '../../../components/ui/icon-button'
import { CodeTabBody } from './CodeTabBody'
import { CodePanelBar } from './CodePanelBar'
import { usePanelView } from './usePanelView'
import type { CodePanelProps } from './usePanelView'
import { usePanelNavigation } from './usePanelNavigation'
import { usePanelShortcuts } from './usePanelShortcuts'
import { MIN_TOOL_WIDTH } from './codeTabs'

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
    popover,
    setPopover,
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
    focusChat,
    hide,
    showLauncher,
    dismissLauncher,
    tools,
  } = controller.view
  const {
    browser,
    choose,
    close,
    reopen,
    attach,
    attachReference,
    openTerminal,
    closeTerminal,
    launch,
  } = controller.navigation
  const maxHeight = Math.max(120, size.height - 176)
  const width = Math.min(panel.width, maxWidth)
  const height = Math.min(panel.height, maxHeight)
  const resize = (vertical: boolean) => {
    const value = vertical ? width : height
    const min = vertical ? MIN_TOOL_WIDTH : 120
    const max = vertical ? maxWidth : maxHeight
    const adjust = (amount: number) => {
      const next = Math.min(max, Math.max(min, amount))

      update(vertical ? { width: next } : { height: next })
    }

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

          handle.setPointerCapture(event.pointerId)
          handle.onpointermove = (e) => adjust(value + origin - (vertical ? e.clientX : e.clientY))
          handle.onlostpointercapture = () => {
            handle.onpointermove = null
            handle.onlostpointercapture = null
          }
        }}
      />
    )
  }
  const details = panel.details && wide && !panel.visible
  const draw =
    terminal.open &&
    !retained &&
    ready &&
    !panel.tabs.some(
      (row) => row.resource.kind === 'terminal' && row.resource.terminalId === terminal.selected,
    )

  return (
    <>
      <CodePanelBar controller={controller} details={details} draw={draw} />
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
      {(details || popover) && (
        <aside
          data-code-details
          className={clsx(
            'min-h-0 overflow-y-auto border-line-control bg-surface text-secondary',
            popover
              ? 'absolute right-2 top-11 z-40 max-h-[80%] w-80 max-w-[96%] rounded-xl border shadow-lg'
              : 'w-72 shrink-0 border-l',
          )}
        >
          <div className="flex h-11 items-center justify-between gap-2 px-3 text-[13px] font-medium text-main">
            {t('Task details')}
            <IconButton
              size="sm"
              icon={<X />}
              label={t('Hide details')}
              onClick={() => {
                if (popover) setPopover(false)
                else update({ details: false })
                focusChat()
              }}
            />
          </div>
          <CodeDetails
            {...shared}
            retention={retention.data}
            attach={attachReference}
            status={status}
            terminals={terminal.terms}
            openBrowser={browser}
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
        </aside>
      )}
      <div
        ref={root}
        className={clsx(
          'min-h-0 min-w-0 shrink-0 flex-col bg-surface',
          panel.visible ? 'flex' : 'hidden',
          cover
            ? 'absolute inset-0 z-30'
            : overlay
              ? 'absolute bottom-4 right-4 z-30 h-[70%] rounded-xl border border-line-control shadow-xl'
              : 'relative border-l border-line-control',
        )}
        style={cover ? undefined : { width }}
      >
        {!cover && resize(true)}
        <CodeTabStrip
          panel={panel}
          narrow={narrow}
          corner={corner}
          dirty={dirty}
          canReopen={!!closed.length}
          update={update}
          launch={showLauncher}
          hide={hide}
          close={close}
          reopen={reopen}
        />
        {!ready &&
        !panel.tabs.some((tab) => tab.id === panel.active && tab.resource.kind === 'usage') ? (
          <div className="p-4 text-sm text-secondary">
            {retention.isError ? (
              <button type="button" onClick={() => void retention.refetch()}>
                {t('Checkout unavailable. Retry')}
              </button>
            ) : (
              t('Checking workspace…')
            )}
          </div>
        ) : (
          <>
            {launcher && (
              <div data-code-launcher className="mx-auto w-full max-w-sm overflow-y-auto px-4 py-5">
                <div className="mb-3 flex items-center justify-between gap-1 text-[13px] font-medium text-main">
                  {t('Open in workspace')}
                  {panel.tabs.length > 0 && (
                    <IconButton
                      label={t('Back to tabs')}
                      size="sm"
                      icon={<X />}
                      onClick={dismissLauncher}
                    />
                  )}
                </div>
                {tools.map(([shortcut, resource], i) => {
                  const Icon = resourceIcons[resource.kind]

                  return (
                    <button
                      autoFocus={!i}
                      key={resource.kind}
                      type="button"
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm text-secondary hover:bg-state-hover focus-visible:bg-state-selected"
                      onClick={() => launch(resource)}
                    >
                      <Icon className="size-4" />
                      <span className="mr-auto">{resourceLabel(resource)}</span>
                      <kbd className="text-xs text-tertiary">{shortcut}</kbd>
                    </button>
                  )
                })}
                {closed.length > 0 && (
                  <button
                    type="button"
                    className="mt-3 flex items-center gap-2 px-2 py-2 text-xs text-secondary"
                    onClick={reopen}
                  >
                    <RotateCcw size={14} />
                    {t('Reopen closed tab')}
                  </button>
                )}
              </div>
            )}
            {panel.tabs.map((tab) => (
              <CodeTabBody key={tab.id} controller={controller} tab={tab} />
            ))}
          </>
        )}
      </div>
    </>
  )
}
