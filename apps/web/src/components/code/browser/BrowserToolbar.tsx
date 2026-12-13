import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  History,
  PictureInPicture2,
  RefreshCw,
  RotateCw,
  Search,
  SlidersHorizontal,
  X,
} from '../icons'
import { t } from '../../../i18n'
import { IconButton } from '../../ui/icon-button'
import { Button } from '../../ui/button'
import type { BrowserTarget } from './useProjectBrowser'
import type { useBrowserControls } from './useBrowserControls'

const selectClass =
  'max-w-full rounded-md border border-line-control bg-surface px-1.5 py-1 text-xs'

export function BrowserToolbar({
  controls,
  profile,
  floating,
  float,
}: {
  controls: ReturnType<typeof useBrowserControls>
  profile: BrowserTarget['profile']
  floating: boolean
  float: () => void
}) {
  const {
    browser,
    viewports,
    view,
    viewport,
    rotate,
    turn,
    zoom,
    scale,
    dark,
    theme,
    more,
    expand,
    term,
    find,
    ask,
    addressRef,
    artifact,
    ready,
    human,
    live,
    findText,
    toggle,
    navigate,
  } = controls
  const { agent, frame, send, address, setAddress, recording } = browser

  return (
    <>
      <form
        className="flex items-center gap-0.5 border-b border-line-control px-1.5 py-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          navigate()
        }}
      >
        <IconButton
          size="sm"
          type="button"
          icon={<ArrowLeft />}
          disabled={!human || !frame?.back}
          label={t('Go back')}
          onClick={() => send({ type: 'back' })}
        />
        <IconButton
          size="sm"
          type="button"
          icon={<ArrowRight />}
          disabled={!human || !frame?.forward}
          label={t('Go forward')}
          onClick={() => send({ type: 'forward' })}
        />
        <IconButton
          size="sm"
          type="button"
          icon={<RefreshCw />}
          disabled={!human || !frame?.url}
          label={t('Reload page')}
          onClick={() => send({ type: 'reload' })}
        />
        <input
          ref={addressRef}
          aria-label={t('Preview address')}
          value={address}
          disabled={agent}
          placeholder={t('Enter address or localhost port')}
          maxLength={4096}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setAddress(event.target.value)}
          className="mx-1 min-w-0 flex-1 rounded-md bg-surface-sunken px-2.5 py-1.5 text-main"
        />
        <IconButton
          size="sm"
          type="submit"
          icon={<ArrowRight />}
          disabled={!human || !address}
          label={t('Open address')}
        />
        <IconButton
          size="sm"
          type="button"
          icon={<Search />}
          label={t('Find on page')}
          disabled={!live}
          onClick={() => toggle('find')}
        />
        <IconButton
          size="sm"
          type="button"
          icon={<SlidersHorizontal />}
          label={t('Preview settings')}
          onClick={() => toggle('settings')}
        />
      </form>
      {more === 'find' && (
        <form
          className="flex items-center gap-1 border-b border-line-control p-1.5"
          onSubmit={(event) => {
            event.preventDefault()
            findText()
          }}
        >
          <input
            autoFocus
            data-find
            className="min-w-0 flex-1 px-2"
            aria-label={t('Find on page')}
            placeholder={t('Find on page')}
            maxLength={240}
            value={term}
            onChange={(e) => find(e.target.value)}
          />
          <IconButton
            size="sm"
            type="button"
            label={t('Previous match')}
            icon={<ChevronUp />}
            onClick={() => findText(true)}
          />
          <IconButton size="sm" type="submit" label={t('Next match')} icon={<ChevronDown />} />
          <IconButton
            size="sm"
            type="button"
            label={t('Close find')}
            icon={<X />}
            onClick={() => expand(undefined)}
          />
        </form>
      )}
      {more === 'settings' && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line-control p-2">
          <select
            className={selectClass}
            aria-label={t('Viewport')}
            value={view}
            disabled={recording || agent}
            onChange={(e) => viewport(e.target.value as typeof view)}
          >
            {Object.entries(viewports).map(([key, [w, h]]) => (
              <option key={key} value={key}>
                {
                  {
                    desktop: t('Desktop'),
                    phone: t('Phone'),
                    tablet: t('Tablet'),
                    laptop: t('Laptop'),
                  }[key]
                }{' '}
                · {w} × {h}
              </option>
            ))}
          </select>
          <IconButton
            size="sm"
            icon={<RotateCw />}
            label={t('Rotate viewport')}
            disabled={recording || agent}
            onClick={() => turn(!rotate)}
          />
          <select
            className={selectClass}
            aria-label={t('Preview zoom')}
            value={zoom}
            onChange={(e) => scale(Number(e.target.value))}
          >
            <option value="0">{t('Fit')}</option>
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map((zoom) => (
              <option key={zoom} value={zoom}>
                {zoom * 100}%
              </option>
            ))}
          </select>
          <select
            className={selectClass}
            aria-label={t('Page appearance')}
            disabled={agent}
            value={dark ? 'dark' : 'light'}
            onChange={(e) => theme(e.target.value === 'dark')}
          >
            <option value="light">{t('Light')}</option>
            <option value="dark">{t('Dark')}</option>
          </select>
          <select
            className={selectClass}
            aria-label={t('Browser profile')}
            disabled={agent || recording || !!artifact}
            value={profile}
            onChange={() => ask('profile')}
          >
            <option value="private">{t('Private tab')}</option>
            <option value="task">{t('Task profile')}</option>
          </select>
          <IconButton
            size="sm"
            icon={<History />}
            label={t('Page history')}
            disabled={!human || !frame?.history.length}
            onClick={() => toggle('history')}
          />
          <IconButton
            size="sm"
            icon={<PictureInPicture2 />}
            label={floating ? t('Dock preview') : t('Float preview')}
            aria-pressed={floating}
            onClick={float}
          />
          {ready && (
            <Button size="sm" variant="ghost" onClick={browser.disconnect}>
              {t('Disconnect')}
            </Button>
          )}
          <p className="w-full text-[11px] text-tertiary">
            {profile === 'private'
              ? t('Only you control this tab. Use a Task profile to allow handoff.')
              : t(
                  'Task tabs share site data on this checkout until the last tab expires. AI control requires a separate handoff.',
                )}
          </p>
        </div>
      )}
      {more === 'history' && (
        <div className="grid max-h-44 overflow-auto border-b border-line-control p-1.5">
          {frame?.history
            .slice()
            .reverse()
            .map((item) => (
              <button
                key={item.id}
                className="truncate rounded-md p-2 text-left hover:bg-state-hover"
                onClick={() => {
                  expand(undefined)
                  send({ type: 'history', id: item.id })
                }}
              >
                {item.url}
              </button>
            ))}
        </div>
      )}
    </>
  )
}
