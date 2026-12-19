import clsx from 'clsx'
import { useReducedMotion } from 'framer-motion'
import { CornerDownLeft } from 'lucide-react'
import { useState } from 'react'

import { BotAvatarImage } from '../../../components/agent/BotAvatarImage'
import { PixelOffice } from '../../../components/secondary-sidebar/PixelOffice'
import { Button } from '../../../components/ui/button'
import { InputGroupInput } from '../../../components/ui/input-group'
import { t } from '../../../i18n'

import { Typewriter } from './Typewriter'

import type { CSSProperties, RefObject } from 'react'

const BOTS = ['01-vermeer-girl.svg', '07-ada.svg', '03-mona-lisa.svg']

// The entrance, in ms from mount: the greeting types, the scene draws in, the sign
// drops from the ceiling, the Bots walk on, and the name appears on the sign.
const AT = { title: 250, body: 1450, scene: 1500, sign: 2000, bots: 2250, name: 2300, footer: 2650 }
const at = (ms: number) => ({ '--d': `${String(ms)}ms` }) as CSSProperties

/**
 * The create screen: a greeting, then the workspace name lettered onto a hanging
 * sign, with the Bots waiting in the office below it.
 */
export function NameYourPlace({
  firstName,
  inputRef,
  name,
  onNameChange,
  onCreate,
  canCreate,
  creating,
}: {
  firstName: string
  inputRef: RefObject<HTMLInputElement | null>
  name: string
  onNameChange: (value: string) => void
  onCreate: () => void
  canCreate: boolean
  creating: boolean
}) {
  const reduce = useReducedMotion() ?? false
  // The suggested name types onto the sign once; typing over it shows it whole at once.
  const [touched, setTouched] = useState(false)
  const suggesting = Boolean(name) && !reduce && !touched && !creating
  const title = firstName
    ? t('Hi {name}. Let’s put your team on the map.', { name: firstName })
    : t('Let’s put your team on the map.')

  return (
    <div
      className={clsx(
        'titlebar-no-drag w-full',
        creating && 'onb-raising',
        touched && 'onb-editing',
      )}
    >
      <h1 className="text-balance [overflow-wrap:anywhere] text-[27px] font-semibold leading-tight tracking-[-0.02em] text-main">
        <Typewriter text={title} delay={AT.title} tick={30} reduce={reduce} />
      </h1>
      <p className="mt-2.5 max-w-[46ch] text-pretty text-[14.5px] leading-relaxed text-secondary">
        <Typewriter
          text={t(
            'Your Bots, Tasks and teammates all show up in one place. Give it a name. You can change it later.',
          )}
          delay={AT.body}
          tick={45}
          words
          caret={false}
          reduce={reduce}
        />
      </p>

      <div className="onb-in-scene mt-8" style={at(AT.scene)}>
        <div className="onb-scene office-wall px-corners overflow-hidden">
          <PixelOffice layout="lobby" />
          <div
            className="onb-in-sign absolute inset-x-0 top-5 flex flex-col items-center"
            style={at(AT.sign)}
          >
            <label className="onb-sign px-corners block w-[78%] cursor-text">
              <div className="onb-sign-board px-corners px-5 pb-3.5 pt-3 text-center">
                <span className="block text-[10.5px] font-semibold uppercase tracking-[0.16em] text-tertiary">
                  {t('Welcome to')}
                </span>
                <div className="relative mt-1 text-[22px] font-semibold tracking-[-0.01em]">
                  {suggesting && (
                    <span className="pointer-events-none absolute inset-x-0 truncate" aria-hidden>
                      <Typewriter text={name} delay={AT.name} tick={45} reduce={reduce} />
                    </span>
                  )}
                  <InputGroupInput
                    ref={inputRef}
                    type="text"
                    required
                    maxLength={80}
                    value={name}
                    onPointerDown={() => setTouched(true)}
                    disabled={creating}
                    aria-label={t('Workspace name')}
                    placeholder={t('Name your workspace…')}
                    onChange={(e) => {
                      setTouched(true)
                      onNameChange(e.target.value)
                    }}
                    onKeyDown={(e) => {
                      setTouched(true)
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && canCreate) {
                        e.preventDefault()
                        onCreate()
                      }
                    }}
                    className={clsx(
                      'w-full truncate bg-transparent text-center text-main outline-none placeholder:text-tertiary disabled:opacity-100',
                      suggesting && 'opacity-0',
                    )}
                  />
                </div>
              </div>
            </label>
          </div>
          <div
            className="absolute bottom-1 left-1/2 flex w-[34%] -translate-x-1/2 items-end justify-center"
            aria-hidden
          >
            {BOTS.map((file, i) => (
              <span key={file} className="onb-in-bot w-1/3" style={at(AT.bots + i * 110)}>
                <BotAvatarImage file={file} className="onb-bot w-full object-contain" />
              </span>
            ))}
          </div>
        </div>
      </div>

      <div
        className="onb-in-rise mt-5 flex min-h-9 items-center justify-between gap-4"
        style={at(AT.footer)}
      >
        {creating ? (
          <p role="status" className="flex items-center gap-2.5 text-[13.5px] text-secondary">
            <span className="onb-blocks flex gap-1 text-main" aria-hidden>
              <span />
              <span />
              <span />
            </span>
            {t('Raising {name}…', { name: name.trim() })}
          </p>
        ) : (
          <p className="text-[13px] text-tertiary">{t('Your Bots move in next.')}</p>
        )}
        <Button onClick={onCreate} disabled={!canCreate} className="shrink-0">
          {t('Create workspace')}
          <CornerDownLeft className="size-3.5 opacity-60" strokeWidth={2.2} />
        </Button>
      </div>
    </div>
  )
}
