import { ArrowRight, Dices } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'

import { Portrait } from './Portrait'

import type { Look } from './Portrait'
import type { ReactNode } from 'react'

const names = ['Mochi', 'Nori', 'Pico', 'Kiko', 'Milo', 'Sora']

function firstBotSubtitle(connected: boolean, managed?: boolean) {
  if (managed) return t('Choose a name and a face for your private chat.')
  if (connected) return t('Check the account and model for your first message.')

  return t('Choose a face and name. You can connect an account later.')
}

export function FirstBot({
  picker,
  connected,
  managed,
  disabled = false,
  onCreate,
  onDefer,
}: {
  picker: ReactNode
  connected: boolean
  managed?: boolean
  disabled?: boolean
  onDefer?: (name: string, look: Look) => void
  onCreate: (bot: { name: string; look: Look; message: string }) => void
}) {
  const [name, setName] = useState(names[0])
  const [look, setLook] = useState({ ears: 0, color: 0 })
  const [draft, setDraft] = useState<string>()
  const display = name.trim() || 'Bot'
  const message = managed
    ? (draft ?? t('Hi {name}! Help me set up my workspace and get started.', { name: display }))
    : `Hi ${display}! Help me set up my workspace and get started.`
  const blocked = disabled || !name.trim() || !message.trim()

  return (
    <div className="@container m-auto w-full max-w-[750px] shrink-0">
      <div className="grid items-center gap-6 @[650px]:grid-cols-[43%_1fr] @[650px]:gap-10">
        <div className="mx-auto w-full max-w-[215px] @[650px]:max-w-[320px]">
          <Portrait name={display} look={look} setLook={setLook} />
        </div>
        <form
          className="mx-auto w-full min-w-0 max-w-[400px] space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (blocked) return
            onCreate({ name: display, look, message: message.trim() })
          }}
        >
          <header>
            <h1 className="break-words text-[26px] leading-8 font-semibold tracking-tight">
              {connected
                ? t('Get started with {name}', { name: display })
                : t('Create your first Bot')}
            </h1>
            <p className="mt-1 text-sm text-secondary">{firstBotSubtitle(connected, managed)}</p>
          </header>
          <div>
            <label htmlFor="gb-name" className="text-sm font-medium">
              {t('Name')}
            </label>
            <div className="gb-field">
              <input
                id="gb-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={32}
                className="min-w-0 flex-1 bg-transparent outline-none"
              />
              <button
                type="button"
                className="cursor-pointer p-1 text-secondary"
                aria-label={t('Suggest a name')}
                onClick={() => {
                  const pool = names.filter((n) => n !== name)

                  setName(pool[crypto.getRandomValues(new Uint8Array(1))[0] % pool.length])
                }}
              >
                <Dices size={18} />
              </button>
            </div>
          </div>
          <div>
            {connected && <p className="mb-1.5 text-sm font-medium">{t('AI account')}</p>}
            {picker}
          </div>
          {managed ? (
            <div className="space-y-1.5">
              <label htmlFor="gb-message" className="block text-sm font-medium">
                {t('First message')}
              </label>
              <textarea
                id="gb-message"
                className="block w-full resize-y rounded-xl border border-line-control bg-transparent px-3 py-2 text-sm focus-visible:outline-accent-primary"
                value={message}
                rows={3}
                maxLength={20000}
                onChange={(event) => setDraft(event.target.value)}
              />
              <p className="text-xs leading-5 text-secondary">
                {t('Sending uses AI credits. Computer time counts while awake, even when idle.')}
              </p>
            </div>
          ) : (
            <div className="text-[13px] leading-5 text-secondary">
              <p className="mb-1.5 font-medium text-main">
                {connected
                  ? t('Sent as soon as you start the chat')
                  : t('Your message when you start the chat')}
              </p>
              <p className="break-words border-l-2 border-accent-primary pl-3 text-sm">{message}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {connected && onDefer && (
              <Button
                type="button"
                variant="ghost"
                disabled={!name.trim()}
                onClick={() => onDefer(display, look)}
              >
                {t('Set up later')}
              </Button>
            )}
            <Button
              type="submit"
              variant={connected ? 'primary' : 'secondary'}
              className="min-h-10 min-w-0 grow"
              disabled={blocked}
            >
              <span className="truncate">
                {managed
                  ? t('Create & send message')
                  : connected
                    ? t('Create & start chat')
                    : t('Create {name} without an account', { name: display })}
              </span>
              <ArrowRight size={15} />
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
