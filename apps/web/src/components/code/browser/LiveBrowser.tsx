import { ArrowLeft, ArrowRight, Camera, MousePointer2, RotateCw } from 'lucide-react'
import { useCallback, useState } from 'react'
import { createPortal } from 'react-dom'
import { BrowserTabs } from './BrowserTabs'
import { t } from '../../../i18n'
import { useLiveBrowser } from './useLiveBrowser'
import { IconButton } from '../../ui/icon-button'
import { PreviewCanvas } from './PreviewCanvas'
import { siteLabel } from './siteLabel'

export type Props = {
  teamId: string
  sessionId: string
  streamId: string
  header: HTMLDivElement | null
  active: number
  tabs: number[]
  compact: boolean
}
export default function LiveBrowser(props: Props) {
  const [choice, choose] = useState<number>()
  const tab = choice && props.tabs.includes(choice) ? choice : props.active
  const [labels, setLabels] = useState<Record<number, string>>({})
  const [agent, control] = useState(true)
  const label = useCallback((id: number, url: string) => {
    const name = siteLabel(url) ?? ''

    setLabels((old) => (old[id] === name ? old : { ...old, [id]: name }))
  }, [])

  return (
    <>
      {props.header &&
        !props.compact &&
        createPortal(
          <BrowserTabs
            tabs={props.tabs}
            active={tab}
            choose={choose}
            labels={labels}
            locked={!agent}
          />,
          props.header,
        )}
      <BrowserTab
        {...props}
        key={tab}
        tab={tab}
        choose={choose}
        label={label}
        agent={agent}
        control={control}
      />
    </>
  )
}

function BrowserTab(props: Parameters<typeof useLiveBrowser>[0] & { agent: boolean }) {
  const { agent, compact, sessionId } = props
  const { canvas, cursor, frame, status, visible, send } = useLiveBrowser(props)
  const [draft, edit] = useState<string>()
  const unavailable = !visible || (!!status && status !== t('Private page'))
  const locked = agent || unavailable

  return (
    <div className="flex h-full min-h-0 flex-col">
      {!compact && (
        <div className="flex shrink-0 items-center gap-0.5 border-b border-line-control p-1.5 text-xs text-main">
          <IconButton
            label={t('Back')}
            icon={<ArrowLeft />}
            disabled={locked || !frame?.back}
            onClick={() => send({ type: 'back' })}
          />
          <IconButton
            label={t('Forward')}
            icon={<ArrowRight />}
            disabled={locked || !frame?.forward}
            onClick={() => send({ type: 'forward' })}
          />
          <IconButton
            label={t('Reload')}
            icon={<RotateCw />}
            disabled={locked}
            onClick={() => send({ type: 'reload' })}
          />
          <input
            aria-label={t('Address')}
            className="min-w-0 flex-1 rounded-lg bg-surface-sunken px-2 py-1.5"
            value={draft ?? frame?.url ?? ''}
            readOnly={locked}
            onChange={(e) => edit(e.target.value)}
            onBlur={() => edit(undefined)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && draft && !locked) {
                const url = /^https?:\/\//i.test(draft) ? draft : 'https://' + draft

                if (URL.canParse(url) && !new URL(url).username && !new URL(url).password)
                  send({ type: 'navigate', url })
                edit(undefined)
              }
            }}
          />
          <IconButton
            label={t('Save screenshot')}
            icon={<Camera />}
            disabled={!frame || !!status}
            onClick={() => {
              const link = document.createElement('a')

              link.download = 'preview.png'
              link.href = canvas.current!.toDataURL()
              link.click()
            }}
          />
          <button
            type="button"
            disabled={unavailable || (!agent && frame?.sensitive)}
            className="shrink-0 rounded-lg border border-line-control px-2 py-1.5 hover:bg-state-hover"
            onClick={() => send({ type: 'handoff', agent: !agent })}
          >
            {agent ? t('Take over') : t('Hand back')}
          </button>
        </div>
      )}
      <div className="relative grid min-h-0 flex-1 place-items-center overflow-hidden [container-type:size]">
        <div className="relative w-[min(100cqw,160cqh)]">
          <PreviewCanvas
            browser={{ send, canvas, agent: locked || compact, frame }}
            tool="pointer"
            reset={() => undefined}
            scope={sessionId}
            zoom={0}
            overlay={
              <div
                ref={cursor}
                hidden={!agent}
                className="pointer-events-none absolute inset-0 opacity-0 transition-[opacity,transform] duration-150 ease-out motion-reduce:transition-none"
              >
                <span className="absolute -left-2 -top-2 size-4 rounded-full border-2 border-accent-primary opacity-0" />
                <MousePointer2 className="size-4 fill-accent-primary text-white drop-shadow" />
              </div>
            }
          />
        </div>
        {frame?.recording && agent && !frame.sensitive && (
          <span
            role="status"
            aria-label={t('Recording')}
            className="pointer-events-none absolute left-2 top-2 flex items-center gap-1 rounded-md bg-black/65 px-1.5 py-1 text-[10px] font-medium text-white"
          >
            <span className="size-1.5 rounded-full bg-status-danger" />
            REC
          </span>
        )}
        {status && (
          <span
            role="status"
            className="absolute rounded-md bg-surface-raised px-2 py-1 text-xs text-secondary"
          >
            {status}
          </span>
        )}
      </div>
    </div>
  )
}
