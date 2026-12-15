import { t } from '../../../i18n'
import { Button } from '../../ui/button'
import { IconButton } from '../../ui/icon-button'
import { Input } from '../../ui/input'
import { InputGroup, InputGroupInput } from '../../ui/input-group'
import { AppSelect } from '../../ui/select'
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

import type { useBrowserControls } from './useBrowserControls'
import type { BrowserTarget } from './useProjectBrowser'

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
        className="code-panel-toolbar"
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
        <InputGroup className="group/address mx-0.5 flex h-7 min-w-0 flex-1 items-center rounded-md pr-0.5 pl-2 hover:bg-state-hover focus-within:bg-state-hover">
          <InputGroupInput
            ref={addressRef}
            aria-label={t('Preview address')}
            value={address}
            disabled={agent}
            placeholder={t('Enter address or localhost port')}
            maxLength={4096}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setAddress(event.target.value)}
            className="truncate text-[12.5px] text-main placeholder:text-tertiary"
          />
          <IconButton
            size="sm"
            type="submit"
            icon={<ArrowRight />}
            disabled={!human || !address}
            label={t('Open address')}
            className="opacity-0 group-hover/address:opacity-100 group-focus-within/address:opacity-100 [@media(hover:none)]:opacity-100"
          />
        </InputGroup>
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
          className="code-panel-toolbar"
          onSubmit={(event) => {
            event.preventDefault()
            findText()
          }}
        >
          <Input
            autoFocus
            data-find
            className="code-search-field flex-1"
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
          <AppSelect
            size="sm"
            className="min-w-0"
            ariaLabel={t('Viewport')}
            value={view}
            disabled={recording || agent}
            onValueChange={(next) => viewport(next as typeof view)}
            variant="toolbar"
            options={Object.entries(viewports).map(([key, [w, h]]) => ({
              value: key,
              label: `${{ desktop: t('Desktop'), phone: t('Phone'), tablet: t('Tablet'), laptop: t('Laptop') }[key] ?? key} · ${w} × ${h}`,
            }))}
          />
          <IconButton
            size="sm"
            icon={<RotateCw />}
            label={t('Rotate viewport')}
            disabled={recording || agent}
            onClick={() => turn(!rotate)}
          />
          <AppSelect
            size="sm"
            className="min-w-0"
            ariaLabel={t('Preview zoom')}
            value={String(zoom)}
            onValueChange={(next) => scale(Number(next))}
            variant="toolbar"
            options={[
              { value: '0', label: t('Fit') },
              ...[0.5, 0.75, 1, 1.25, 1.5, 2].map((n) => ({
                value: String(n),
                label: `${n * 100}%`,
              })),
            ]}
          />
          <AppSelect
            size="sm"
            className="min-w-0"
            ariaLabel={t('Page appearance')}
            disabled={agent}
            value={dark ? 'dark' : 'light'}
            onValueChange={(next) => theme(next === 'dark')}
            variant="toolbar"
            options={[
              { value: 'light', label: t('Light') },
              { value: 'dark', label: t('Dark') },
            ]}
          />
          <AppSelect
            size="sm"
            className="min-w-0"
            ariaLabel={t('Browser profile')}
            disabled={agent || recording || Boolean(artifact)}
            value={profile}
            onValueChange={() => ask('profile')}
            variant="toolbar"
            options={[
              { value: 'private', label: t('Private tab') },
              { value: 'task', label: t('Task profile') },
            ]}
          />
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
              <Button
                variant="plain"
                key={item.id}
                className="truncate rounded-md p-2 text-left hover:bg-state-hover"
                onClick={() => {
                  expand(undefined)
                  send({ type: 'history', id: item.id })
                }}
              >
                {item.url}
              </Button>
            ))}
        </div>
      )}
    </>
  )
}
