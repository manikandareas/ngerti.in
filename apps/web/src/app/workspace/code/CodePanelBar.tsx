import { createPortal } from 'react-dom'

import { DetailPanel, PanelRight, PanelBottom } from '../../../components/code/icons'
import { AppAlertDialog } from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { IconButton } from '../../../components/ui/icon-button'
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '../../../components/ui/popover'
import { t } from '../../../i18n'

import { bindingHint } from './codeBindings'
import { CodeFollow } from './CodeFollow'
import { openResource } from './codeTabs'

import type { CodePanelController } from './usePanelNavigation'
import type { ReactNode } from 'react'

export function CodePanelBar({
  controller,
  details,
  card,
  draw,
}: {
  controller: CodePanelController
  details: boolean
  card: ReactNode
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
    setPopover,
    wide,
    narrow,
    canUseTerminal,
    retained,
    ready,
    layout,
    repository,
    shared,
    update,
    remember,
    requestToolFocus,
    showLauncher,
  } = controller.view
  const { close, toggleTerminal, toggleDetails } = controller.navigation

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
            {wide && !panel.visible ? (
              <IconButton
                label={t('Task details')}
                icon={<DetailPanel />}
                aria-expanded={details}
                onClick={toggleDetails}
                className={details ? 'bg-state-selected text-primary' : undefined}
              />
            ) : (
              <Popover open={popover} onOpenChange={setPopover}>
                <PopoverTrigger
                  render={
                    <Button
                      variant="plain"
                      className="inline-flex size-7 items-center justify-center rounded-lg text-tertiary hover:bg-state-hover aria-expanded:bg-state-selected"
                    />
                  }
                  aria-label={t('Task details')}
                  title={t('Task details')}
                >
                  <DetailPanel />
                </PopoverTrigger>
                <PopoverContent
                  align="end"
                  className="w-[17.5rem] overflow-y-auto"
                  data-code-details
                >
                  <PopoverTitle className="sr-only">{t('Task details')}</PopoverTitle>
                  {card}
                </PopoverContent>
              </Popover>
            )}
            {!panel.visible &&
              !retained &&
              ready &&
              (canUseTerminal || Boolean(terminal.terms.length)) && (
                <IconButton
                  label={t('Terminal')}
                  icon={<PanelBottom />}
                  className={draw ? 'bg-state-selected text-primary' : undefined}
                  shortcut={bindings.terminal ? bindingHint(bindings.terminal) : undefined}
                  aria-expanded={draw}
                  onClick={toggleTerminal}
                />
              )}
            {!panel.visible && (
              <IconButton
                label={t('Open workspace')}
                icon={<PanelRight />}
                aria-expanded={false}
                onClick={() => {
                  if (panel.tabs.length) {
                    remember()
                    update({ visible: true })
                    requestToolFocus()
                  } else showLauncher()
                }}
              />
            )}
          </>,
          toolbar,
        )}
    </>
  )
}
