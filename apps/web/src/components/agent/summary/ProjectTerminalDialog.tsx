import { useRef, useState } from 'react'
import { t } from '../../../i18n'
import { detachTerminal } from '../../../workspace-runtime-streams'
import { Modal } from '../../Modal'
import { useProjectTerminal } from './useProjectTerminal'
import type { TerminalProps, ProjectTerminalProps } from './useProjectTerminal'

import '@xterm/xterm/css/xterm.css'
export function ProjectTerminalDialog({
  onClose,
  ...props
}: TerminalProps & { onClose: () => void }) {
  return (
    <Modal
      open
      onClose={onClose}
      closeOnBackdrop={false}
      title={t('Workspace terminal')}
      width={960}
      focusFirstControl={false}
    >
      <ProjectTerminal {...props} />
    </Modal>
  )
}
export function ProjectTerminal(props: ProjectTerminalProps) {
  const { path, servers = [], attach, openBrowser } = props
  const { host, terminalRef, id, inline, status, connected, selected, reconnect } =
    useProjectTerminal(props)
  const [find, setFind] = useState('')
  const lastMatch = useRef(-1)
  const search = () => {
    const term = terminalRef.current

    if (!term || !find) return
    const buffer = term.buffer.active

    for (let i = 1; i <= buffer.length; i++) {
      const row = (lastMatch.current + i) % buffer.length
      const index =
        buffer
          .getLine(row)
          ?.translateToString()
          .toLocaleLowerCase()
          .indexOf(find.toLocaleLowerCase()) ?? -1

      if (index >= 0) {
        lastMatch.current = row
        term.select(index, row, find.length)
        term.scrollToLine(Math.max(0, row - 2))

        return
      }
    }
  }

  return (
    <div
      className={inline ? 'flex min-h-0 min-w-0 flex-1 flex-col gap-1 px-2 pb-2' : 'grid gap-2 p-4'}
    >
      {inline && (
        <div className="flex min-w-0 items-center gap-2 text-xs text-secondary">
          <span role="status" className="mr-auto truncate" title={path}>
            {status}
            {connected === 'attached' ? ' · ' + path : ''}
          </span>
          {(connected === 'detached' || connected === 'busy' || connected === 'failed') && (
            <button type="button" onClick={reconnect}>
              {t('Reconnect')}
            </button>
          )}
          {connected === 'attached' && (
            <button type="button" onClick={() => detachTerminal(id)}>
              {t('Detach')}
            </button>
          )}
          {selected && (
            <button type="button" onClick={() => void navigator.clipboard.writeText(selected)}>
              {t('Copy')}
            </button>
          )}
          <input
            aria-label={t('Find output')}
            placeholder={t('Find')}
            className="min-w-0 max-w-24 rounded bg-state-selected px-1.5 py-1"
            value={find}
            onChange={(e) => {
              setFind(e.target.value)
              lastMatch.current = -1
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') search()
            }}
          />
          <button type="button" onClick={() => terminalRef.current?.clear()}>
            {t('Clear')}
          </button>
          {selected && attach && (
            <button type="button" onClick={() => attach(selected)}>
              {t('Attach selection')}
            </button>
          )}
        </div>
      )}
      {inline && servers.length > 0 && connected === 'attached' && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
          {servers.map((url) => (
            <div key={url} className="flex items-center gap-1">
              {openBrowser ? (
                <button
                  className="hover:underline"
                  title={t('Open in Browser')}
                  onClick={() => openBrowser(url)}
                >
                  {url}
                </button>
              ) : (
                <span>{url}</span>
              )}
              <button
                className="text-tertiary"
                onClick={() => void navigator.clipboard.writeText(url)}
              >
                {t('Copy address')}
              </button>
            </div>
          ))}
        </div>
      )}
      {!inline && (
        <>
          <p title={path} className="truncate text-xs text-secondary">
            {path}
          </p>
          <p role="status" className="text-xs text-secondary">
            {status}
          </p>
        </>
      )}
      <div
        ref={host}
        className={
          inline
            ? 'min-h-0 flex-1 overflow-hidden rounded-md bg-surface p-1'
            : 'h-[60vh] overflow-hidden rounded-lg border border-line-control bg-surface p-2'
        }
      />
      {!inline && (
        <p className="text-xs text-tertiary">
          {t(
            'Closing this terminal stops its process. It is connected to the selected task computer.',
          )}
        </p>
      )}
    </div>
  )
}
