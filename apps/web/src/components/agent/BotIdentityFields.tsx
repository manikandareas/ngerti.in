import { clsx } from 'clsx'
import { Crown, Dices, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { resolvePixelAvatar } from '../../../../../packages/pixel-avatar/recipe'
import { t } from '../../i18n'
import { botAvatarBackgroundColor } from '../../lib/botAvatarBackgrounds'
import { newPixelAvatarId } from '../../lib/botAvatars'
import { Button } from '../ui/button'
import { Switch } from '../ui/Switch'
import { PX_CROWN } from '../ui/chatGlyphs'
import { PixelIcon } from '../ui/PixelIcon'
import { Tooltip } from '../ui/tooltip'
import { BotAvatarImage } from './BotAvatarImage'
import { CharacterCaption, Characters, Customize } from './BotCharacterPicker'
import type { Peek } from './BotCharacterPicker'
import type { BotAvatarBackground } from '../../lib/botAvatarBackgrounds'
import type { ReactNode } from 'react'

const TABS = [
  ['characters', 'Characters'],
  ['customize', 'Customize'],
] as const

/** A tint as the stage wears it: softer than the disc behind the face. */
function stage(background: string) {
  return botAvatarBackgroundColor(background)
    ? `rgba(var(--color-avatar-${background}), 0.28)`
    : 'rgba(var(--color-text-base), 0.04)'
}

export function BotIdentityFields({
  name,
  onNameChange: setName,
  avatar,
  onAvatarChange: setAvatar,
  background,
  onBackgroundChange: setBackground,
  photo,
  busy,
  disabled,
  submitLabel,
  identityLocked,
  chief,
  onChiefChange,
  onClose,
  onImport,
  children,
}: {
  name: string
  onNameChange: (name: string) => void
  avatar?: string
  onAvatarChange: (avatar: string) => void
  background: string
  onBackgroundChange: (background: BotAvatarBackground) => void
  photo?: string
  busy: boolean
  disabled?: boolean
  submitLabel: string
  identityLocked?: boolean
  chief?: boolean
  onChiefChange: (value: boolean) => void
  onClose: () => void
  onImport?: () => void
  children?: ReactNode
}) {
  const locked = busy || identityLocked
  const [peek, setPeek] = useState<Peek>({})
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('characters')
  const [rolls, setRolls] = useState(0)
  const recipe = avatar ? resolvePixelAvatar(avatar) : undefined
  const shown = peek.avatar ?? avatar
  const tint = peek.background ?? background

  return (
    <>
      <div
        className="relative mx-5 flex flex-col items-center rounded-2xl pt-6 pb-3 transition-colors duration-300"
        style={{ background: stage(tint) }}
      >
        <span className="relative size-24">
          {botAvatarBackgroundColor(tint) && (
            <span
              className="absolute inset-0 rounded-full transition-colors duration-300"
              style={{ background: botAvatarBackgroundColor(tint) }}
            />
          )}
          {shown ? (
            <BotAvatarImage file={shown} idle className="relative size-24" />
          ) : (
            <img src={photo} alt="" className="size-24 rounded-full object-cover" />
          )}
          {/* The sidebar row's crown (ChatIcon), popping on as the switch turns on. */}
          <PixelIcon
            rows={PX_CROWN}
            size={96 / 18}
            className={clsx(
              'absolute top-0 left-0 text-[#f7c948] transition-[transform,opacity] duration-300 ease-[cubic-bezier(0.34,1.56,0.64,1)] [filter:drop-shadow(1px_1px_0_rgba(0,0,0,0.45))] motion-reduce:transition-none',
              chief
                ? '-translate-x-[15%] -translate-y-[35%] -rotate-[20deg] opacity-100'
                : '-translate-x-[15%] -translate-y-[90%] -rotate-[50deg] scale-50 opacity-0',
            )}
          />
        </span>
        <span className="mt-2 h-4 text-[11.5px] text-tertiary">
          {shown && <CharacterCaption avatar={shown} />}
        </span>
        <Tooltip side="bottom" content="Surprise me">
          <button
            type="button"
            aria-label="Surprise me"
            disabled={locked}
            onClick={() => {
              setRolls(rolls + 1)
              setPeek({})
              setAvatar(newPixelAvatarId(crypto.randomUUID()))
            }}
            className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-full text-secondary transition-colors hover:bg-state-hover hover:text-main"
          >
            <Dices
              className="size-4 transition-transform duration-300 motion-reduce:transition-none"
              style={{ transform: `rotate(${String(rolls * 180)}deg)` }}
            />
          </button>
        </Tooltip>
      </div>
      <div className="px-5 pt-3">
        <input
          aria-label="Bot name"
          placeholder="Name your Bot"
          autoFocus
          maxLength={120}
          value={name}
          disabled={locked}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') event.stopPropagation()
            if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault()
          }}
          className="w-full rounded-xl bg-transparent px-3 py-1.5 text-center text-[18px] font-semibold text-main outline-none transition-colors placeholder:text-tertiary hover:bg-state-hover focus:bg-state-hover"
        />
        <div
          role="tablist"
          aria-label="Look"
          className="mt-3 grid grid-cols-2 gap-0.5 rounded-lg bg-[rgba(var(--color-text-base),0.05)] p-0.5 text-[12.5px]"
        >
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              // A Bot wearing a photo has no character parts until it picks one.
              disabled={locked || (id === 'customize' && !recipe)}
              onClick={() => setTab(id)}
              className="rounded-md py-1 text-tertiary transition-colors hover:text-main disabled:opacity-40 aria-selected:bg-surface-sheet aria-selected:font-medium aria-selected:text-main aria-selected:shadow-sm"
            >
              {label}
            </button>
          ))}
        </div>
        <fieldset
          disabled={locked}
          onPointerLeave={() => setPeek({})}
          className={clsx(
            'm-0 mt-3 min-w-0 overflow-y-auto border-0 p-0 scrollbar-thin',
            onImport
              ? 'h-[clamp(120px,calc(80dvh-556px),232px)]'
              : 'h-[clamp(120px,calc(80dvh-484px),232px)]',
          )}
        >
          {tab === 'customize' && recipe ? (
            <Customize
              recipe={recipe}
              background={background}
              onAvatar={setAvatar}
              onBackground={setBackground}
              onPeek={setPeek}
            />
          ) : (
            <Characters value={avatar} onPick={setAvatar} onPeek={setPeek} />
          )}
        </fieldset>
        {children}
        <BotRoleSwitch
          icon={<Crown className="size-4" />}
          label={t('Chief of Staff')}
          description={t('Manages your Bots, assignments, and routines.')}
          checked={chief ?? false}
          onChange={onChiefChange}
          disabled={chief === undefined || locked}
        />
      </div>
      <div className="sticky bottom-0 z-10 flex justify-end gap-2 bg-surface-sheet px-5 pt-4 pb-5">
        {onImport && (
          <button
            type="button"
            onClick={onImport}
            disabled={locked}
            className="mr-auto text-left text-[12px] text-secondary hover:text-main disabled:opacity-50"
          >
            {t('Import from Grok Bot…')}
          </button>
        )}
        <Button type="button" variant="ghost" disabled={busy} onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button type="submit" disabled={busy || disabled || !name.trim()}>
          {busy && <Loader2 className="size-3.5 animate-spin" />}
          {submitLabel}
        </Button>
      </div>
    </>
  )
}

export function BotRoleSwitch({
  icon,
  label,
  description,
  ...props
}: {
  icon: ReactNode
  label: string
  description: string
  checked: boolean
  onChange: (checked: boolean) => void
  disabled?: boolean
}) {
  return (
    <div className="mt-3 flex items-center gap-3 rounded-2xl bg-[rgba(var(--color-text-base),0.04)] p-2.5">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-surface-sheet text-main shadow-sm">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-medium text-main">{label}</span>
        <span className="block text-[11.5px] text-tertiary">{description}</span>
      </span>
      <Switch label={label} {...props} />
    </div>
  )
}
