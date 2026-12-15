import { Camera, CircleDot, Globe, MousePointer2, Scan, Square, Video } from '../icons'
import { useState } from 'react'
import { api } from '../../../api'
import { t } from '../../../i18n'
import { IconButton } from '../../ui/icon-button'
import { Button } from '../../ui/button'
import { AppAlertDialog } from '../../ui/alert-dialog'
import { useComputerLabel } from '../useComputerLabel'
import { PreviewCanvas } from './PreviewCanvas'
import { ArtifactReview } from './ArtifactReview'
import { isRecordingAvailable, screenshot } from './previewArtifacts'
import type { BrowserTarget } from './useProjectBrowser'
import { useBrowserControls } from './useBrowserControls'
import { BrowserToolbar } from './BrowserToolbar'

export function CodeBrowser({
  changeProfile,
  attached,
  floating,
  float,
  ...target
}: BrowserTarget & {
  changeProfile: (profile: 'private' | 'task') => void
  attached: () => void
  floating: boolean
  float: () => void
}) {
  const { teamId, sessionId, binding, scope, profile } = target
  const label = useComputerLabel(teamId)(binding.computer)
  const controls = useBrowserControls(target)
  const {
    browser,
    zoom,
    more,
    expand,
    tool,
    pick,
    confirm,
    ask,
    artifact,
    ready,
    online,
    live,
    canCapture,
    url,
  } = controls
  const { agent, frame, send, canvas, state, recording, stopRecording, startRecording } = browser
  const [dismissed, setDismissed] = useState<string>()
  const takeShot = () => {
    if (canCapture && frame?.url && canvas.current) screenshot(scope, canvas.current, frame.url)
  }
  const start = () => {
    if (canCapture && frame?.url && startRecording(frame.url)) pick('pointer')
  }

  return (
    <section
      data-code-browser
      className="flex min-h-0 flex-1 flex-col text-xs text-secondary"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && (tool !== 'pointer' || more)) {
          event.stopPropagation()
          pick('pointer')
          expand(undefined)
        }
      }}
    >
      <BrowserToolbar controls={controls} profile={profile} floating={floating} float={float} />
      <div
        className="relative min-h-0 flex-1 overflow-auto overscroll-contain bg-surface-sunken"
        data-preview-frame
      >
        <div hidden={!online}>
          <PreviewCanvas
            browser={browser}
            scope={scope}
            zoom={zoom}
            tool={tool}
            reset={() => pick('pointer')}
          />
        </div>
        {!online && (
          <div className="mx-auto flex min-h-full max-w-sm flex-col items-center justify-center gap-2 p-5 text-center">
            <Globe className="mb-1 size-6 text-tertiary" />
            <span className="text-sm font-medium text-main">{label}</span>
            <p role="status">
              {state === 'connecting'
                ? t('Connecting to this Computer…')
                : state === 'revoked'
                  ? t('Access changed. Check the Project and Computer.')
                  : state === 'unsupported'
                    ? t(
                        'This Computer needs a compatible Chromium browser and an updated Ngertiin host.',
                      )
                    : !ready
                      ? t('Preview disconnected. Check this Computer and your access.')
                      : frame?.sensitive
                        ? t(
                            'Private fields detected. Preview and input are paused. Use Back or enter another address.',
                          )
                        : t('Open a development server on this Computer. Enter its address above.')}
            </p>
            {!ready && state !== 'connecting' && (
              <Button size="sm" onClick={browser.reconnect}>
                {t('Reconnect')}
              </Button>
            )}
            {!ready &&
              url &&
              url.protocol === 'https:' &&
              !/^localhost$|^127\.|^\[|^10\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\.|\.local$/i.test(
                url.hostname,
              ) &&
              url.hostname.includes('.') && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void api.appOpenExternal(url.href)}
                >
                  {t('Open in external browser on this device')}
                </Button>
              )}
          </div>
        )}
      </div>
      {tool !== 'pointer' && (
        <p role="status" className="px-3 pt-2">
          {tool === 'pick'
            ? t('Select an element to comment.')
            : t('Drag over the area to comment.')}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1 border-t border-line-control p-1.5">
        <span title={label} className="mr-auto min-w-0 max-w-48 truncate pl-1">
          {label}
        </span>
        {recording ? (
          <Button size="sm" variant="secondary" onClick={stopRecording}>
            <Square className="size-3 fill-current text-error" />
            {t('Stop recording')}
          </Button>
        ) : artifact ? (
          <Button size="sm" variant="secondary" onClick={() => setDismissed(undefined)}>
            {t('Review capture')}
          </Button>
        ) : (
          !agent && (
            <>
              <IconButton
                size="sm"
                label={t('Pick an element')}
                icon={<MousePointer2 />}
                disabled={!canCapture}
                aria-pressed={tool === 'pick'}
                onClick={() => pick(tool === 'pick' ? 'pointer' : 'pick')}
              />
              <IconButton
                size="sm"
                label={t('Annotate region')}
                icon={<Scan />}
                disabled={!canCapture}
                aria-pressed={tool === 'region'}
                onClick={() => pick(tool === 'region' ? 'pointer' : 'region')}
              />
              <IconButton
                size="sm"
                label={t('Take screenshot')}
                icon={<Camera />}
                disabled={!canCapture}
                onClick={takeShot}
              />
              <IconButton
                size="sm"
                label={isRecordingAvailable() ? t('Record preview') : t('Recording unavailable')}
                icon={<Video />}
                disabled={!canCapture || !isRecordingAvailable()}
                onClick={start}
              />
            </>
          )
        )}
        {profile === 'task' && (
          <Button
            size="sm"
            variant="secondary"
            disabled={(!agent && !live) || recording}
            onClick={() => (agent ? send({ type: 'handoff', agent: false }) : ask('agent'))}
          >
            {agent ? (
              <>
                <CircleDot className="size-3 text-success" />
                {t('AI in control · Take over')}
              </>
            ) : (
              t('Give AI control')
            )}
          </Button>
        )}
      </div>
      {artifact && dismissed !== artifact.file.name && ready && target.active && (
        <ArtifactReview
          scope={scope}
          item={artifact}
          computer={label}
          sessionId={sessionId}
          dismiss={() => setDismissed(artifact.file.name)}
          attached={attached}
        />
      )}
      {confirm && (
        <AppAlertDialog
          open
          title={confirm === 'agent' ? t('Give AI control?') : t('Switch browser profile?')}
          description={
            confirm === 'agent'
              ? t(
                  'While this tab is visible, the AI running this Task can view screenshots, click, and navigate on this site. Check the page for private data first. Take over to stop access.',
                )
              : t(
                  'This starts a fresh tab. The current page and its history stay out of the new profile.',
                )
          }
          confirmLabel={confirm === 'agent' ? t('Give control') : t('Switch profile')}
          onClose={() => ask(undefined)}
          onConfirm={() => {
            if (confirm === 'agent') send({ type: 'handoff', agent: true })
            else changeProfile(profile === 'task' ? 'private' : 'task')
            ask(undefined)
          }}
        />
      )}
    </section>
  )
}
