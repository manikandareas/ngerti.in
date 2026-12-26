import { Modal } from '../../Modal'
import { Button } from '../../ui/button'
import { Detail } from '../CloudNotice'
import { dateTime, number } from '../format'

import { say } from './copy'
import { exitError, exportGone, useExitRequest, useExportDownload } from './useExit'

import type { DeletionTarget } from './DeleteDialog'
import type { PreparedExport } from './useExit'

function size(bytes: number) {
  if (bytes < 1024 * 1024) return `${number(Math.ceil(bytes / 1024))} KiB`

  return `${number(bytes / 1024 / 1024)} MiB`
}

function Prepared({ data, disk }: { data: PreparedExport; disk: boolean }) {
  const { conversations, files, omitted } = data

  return (
    <>
      <p role="status" className="font-medium text-main">
        {say('ready')}
      </p>
      <dl className="rounded-xl bg-surface-sunken px-3 py-2">
        {!disk && <Detail label={say('conversations')}>{number(conversations)}</Detail>}
        <Detail label={say(disk ? 'documents' : 'files')}>{number(files)}</Detail>
        <Detail label={say('size')}>{size(data.bytes)}</Detail>
        <Detail label={say('available')}>{dateTime(data.expiresAt)}</Detail>
      </dl>
      {omitted.conversations + omitted.files > 0 && (
        <p>{say(disk ? 'diskOmitted' : 'omitted', omitted)}</p>
      )}
      <p>{say('sensitive')}</p>
    </>
  )
}

export function ExportDialog({
  teamId,
  close,
  target,
  changed,
}: {
  teamId: string
  close: () => void
  target?: DeletionTarget
  changed: boolean
}) {
  const prepare = useExitRequest<PreparedExport>(teamId, 'exports')
  const download = useExportDownload(teamId)
  const gone = exportGone(download.error)
  const ready = gone ? undefined : prepare.data
  const busy = prepare.isPending || download.isPending
  const error = prepare.error ?? download.error

  function start() {
    download.reset()
    if (ready) download.mutate(ready.id)
    else if (target) prepare.mutate({ scope: 'private_workspace', ...target })
    else prepare.mutate({ scope: 'private_conversations' })
  }

  function label() {
    if (prepare.isPending) return say('preparing')
    if (download.isPending) return say('downloading')

    return ready ? say('download') : say('prepare')
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!busy) close()
      }}
      width={448}
      title={say(target ? 'diskExport' : 'exportTitle')}
      footer={
        <div className="flex flex-wrap justify-end gap-2 px-5 py-3">
          <Button variant="ghost" disabled={busy} onClick={close}>
            {say('close')}
          </Button>
          <Button focusableWhenDisabled={busy} disabled={busy || changed} onClick={start}>
            {label()}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 px-5 py-4 text-[13px] leading-5 text-secondary">
        {ready ? (
          <Prepared data={ready} disk={Boolean(target)} />
        ) : (
          <>
            <p>{say(target ? 'diskScope' : 'exportScope')}</p>
            <p>{say(target ? 'diskExcluded' : 'exportExcluded')}</p>
            <p>{say(target ? 'diskSafe' : 'exportSafe')}</p>
          </>
        )}
        {changed && <p role="alert">{say('changed')}</p>}
        {download.data && <p role="status">{say(download.data)}</p>}
        {error && !busy && <p role="alert">{gone ? say('gone') : exitError(error)}</p>}
      </div>
    </Modal>
  )
}
