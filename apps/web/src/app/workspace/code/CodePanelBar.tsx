import { FileDiff, Info, PanelRight, Terminal } from '../../../components/code/icons'
import { createPortal } from 'react-dom'
import { t } from '../../../i18n'
import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { IconButton } from '../../../components/ui/icon-button'
import { bindingHint } from './codeBindings'
import { CodeFollow } from './CodeFollow'
import { openResource } from './codeTabs'
import type { CodePanelController } from './usePanelNavigation'

export function CodePanelBar({
  controller,
  details,
  draw,
}: {
  controller: CodePanelController
  details: boolean
  draw: boolean
}) {
  const { ws, task, toolbar } = controller.input
  const {
    autoDiff,
    autoPull,
    autoChild,
    bindings,
    active,
    key,
    terminal,
    closing,
    setClosing,
    panel,
    setPanel,
    popover,
    narrow,
    canUseTerminal,
    retained,
    ready,
    layout,
    repository,
    repo,
    shared,
    update,
    remember,
    hide,
    requestToolFocus,
    showLauncher,
  } = controller.view
  const { diff, close, toggleTerminal, toggleDetails } = controller.navigation

  return (
    <>
      {active &&
        ready &&
        layout.isSuccess &&
        !retained &&
        !narrow &&
        !panel.visible &&
        !panel.maximized &&
        !popover &&
        !ws.settingsOpen &&
        !ws.sessionSearchOpen &&
        [autoDiff, autoPull, autoChild].includes('on') && (
          <CodeFollow
            {...shared}
            task={task}
            storageKey={key}
            repository={repository}
            show={(resource) => {
              setPanel((current) => (current.visible ? current : openResource(current, resource)))
            }}
          />
        )}
      {closing && (
        <AppAlertDialog
          open
          destructive
          title={
            closing.preview
              ? t('Close the preview?')
              : closing.terms.length
                ? t('Close terminal and stop its process?')
                : t('Discard unsaved changes?')
          }
          description={
            <>
              {closing.preview && (
                <span>
                  {t('AI control and recording will stop. Unattached captures will be discarded.')}
                </span>
              )}
              {closing.terms.length > 0 && (
                <span>
                  {t(
                    'Running processes in the selected terminals will stop. Hide or detach to keep them running.',
                  )}
                </span>
              )}
              {closing.edits.length > 0 && (
                <span>
                  {t('Unsaved changes will be lost.')} {closing.edits.join(', ')}
                </span>
              )}
            </>
          }
          confirmLabel={
            closing.terms.length || closing.preview ? t('Stop and close') : t('Discard')
          }
          onClose={() => setClosing(undefined)}
          onConfirm={async () => {
            if (closing.terms.length) await terminal.close(closing.terms)
            if (closing.ids.length) close(closing.ids, false, true)
          }}
        />
      )}
      {toolbar &&
        createPortal(
          <>
            <IconButton
              label={t('Task details')}
              icon={<Info />}
              aria-expanded={details || popover}
              onClick={toggleDetails}
            />
            {!retained && ready && (canUseTerminal || !!terminal.terms.length) && (
              <IconButton
                label={t('Terminal')}
                icon={<Terminal />}
                shortcut={bindings.terminal ? bindingHint(bindings.terminal) : undefined}
                aria-expanded={draw}
                onClick={toggleTerminal}
              />
            )}
            {repo && <IconButton label={t('Changes')} icon={<FileDiff />} onClick={() => diff()} />}
            <IconButton
              label={panel.visible ? t('Hide workspace') : t('Open workspace')}
              icon={<PanelRight />}
              aria-expanded={panel.visible}
              onClick={() => {
                if (panel.visible) hide()
                else if (panel.tabs.length) {
                  remember()
                  update({ visible: true })
                  requestToolFocus()
                } else showLauncher()
              }}
            />
          </>,
          toolbar,
        )}
    </>
  )
}
