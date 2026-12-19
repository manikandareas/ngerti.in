import { ArrowLeft, ChevronRight, Globe } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { Button } from '../components/ui/button'
import { InputGroup, InputGroupInput } from '../components/ui/input-group'
import { t } from '../i18n'

import { Heading, Panorama, ServerMark } from './onboarding/Artwork'
import { formatServerHost, normalizeServerEndpoint } from './serverEndpoint'
import { EXAMPLE_URL } from './useLoginServer'

import type { useLoginServer } from './useLoginServer'

type Server = ReturnType<typeof useLoginServer>

export function ServerButton({ server, disabled }: { server: Server; disabled: boolean }) {
  const trigger = useRef<HTMLButtonElement>(null)
  const wasEditing = useRef(false)

  useEffect(() => {
    if (wasEditing.current && !server.editing) trigger.current?.focus()
    wasEditing.current = server.editing
  }, [server.editing])

  if (!server.current) return null
  const host = formatServerHost(server.current)

  return (
    <div className="mt-5 border-t border-line-control pt-2.5">
      <Button
        type="button"
        ref={trigger}
        variant="plain"
        title={server.current}
        aria-label={t('Change workspace server, currently {host}', { host })}
        disabled={disabled}
        onClick={server.edit}
        className="group flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-[13px] text-secondary hover:bg-state-hover"
      >
        <ServerMark className="size-5 shrink-0" />
        <span className="truncate">{host}</span>
        <span className="ml-auto flex items-center gap-1 text-xs font-medium group-hover:text-main">
          {t('Change')}
          <ChevronRight className="size-3.5" aria-hidden />
        </span>
      </Button>
    </div>
  )
}

export function LoginServer({ server }: { server: Server }) {
  const { current, value, setValue, saving, save, cancel } = server
  const [invalid, setInvalid] = useState(false)

  return (
    <>
      <Panorama scene="server" />
      <div className="mb-6 mt-5">
        <Heading title={t('Workspace server')} />
        <p className="mt-2 text-pretty text-[14.5px] leading-relaxed text-secondary">
          {t('Enter the server address your team shared with you.')}
        </p>
      </div>
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          if (!normalizeServerEndpoint(value)) {
            setInvalid(true)

            return
          }
          void save()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && current && !saving) cancel()
        }}
      >
        <div>
          <label
            htmlFor="workspace-server"
            className="mb-2 block text-[13px] font-medium text-main"
          >
            {t('Server URL')}
          </label>
          <InputGroup className="flex h-10 items-center gap-2.5 rounded-lg border border-line-control bg-surface-sheet px-3 text-sm">
            <Globe aria-hidden className="size-4 text-secondary" />
            <InputGroupInput
              id="workspace-server"
              inputMode="url"
              autoFocus
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              value={value}
              onFocus={(event) => event.currentTarget.select()}
              onChange={(event) => {
                setInvalid(false)
                setValue(event.target.value)
              }}
              placeholder={EXAMPLE_URL}
              disabled={saving}
              aria-invalid={invalid}
              aria-describedby={invalid ? 'server-error' : undefined}
            />
          </InputGroup>
          {invalid && (
            <p role="alert" id="server-error" className="mt-2 text-[13px] text-status-danger">
              {t('Enter a valid server address, like {url}.', { url: EXAMPLE_URL })}
            </p>
          )}
        </div>
        <Button type="submit" disabled={saving || !value.trim()}>
          {saving ? t('Connecting…') : t('Save server')}
        </Button>
        {current && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={cancel}
            disabled={saving}
            className="self-center"
          >
            <ArrowLeft className="size-4" aria-hidden />
            {t('Back to sign-in')}
          </Button>
        )}
      </form>
    </>
  )
}
