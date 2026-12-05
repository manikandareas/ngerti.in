// Redesign: Edit Bot as a small character studio. The Bot stands on a stage in its own tint,
// and every character, colour or trait shows on it while hovered, before it is picked.
import { useQueryClient } from '@tanstack/react-query'
import { clsx } from 'clsx'
import { Crown, Dices, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { avatarColors } from '../../../../../packages/pixel-avatar/palette'
import { encodePixelAvatar, resolvePixelAvatar } from '../../../../../packages/pixel-avatar/recipe'
import { api } from '../../api'
import { BotAvatarImage } from '../../components/agent/BotAvatarImage'
import { Modal } from '../../components/Modal'
import { setListedChiefOfStaff, useAgentSessions } from '../../components/sidebar/agentSessions'
import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { PX_CROWN } from '../../components/ui/chatGlyphs'
import { PixelIcon } from '../../components/ui/PixelIcon'
import { toast } from '../../components/ui/toast'
import { Tooltip } from '../../components/ui/tooltip'
import {
  pickAgentAvatar,
  useAgentAvatarBackground,
  useAgentAvatarPick,
} from '../../lib/agentAvatarChoices'
import { trustedAvatarURL } from '../../lib/avatarUrl'
import {
  BOT_AVATAR_BACKGROUNDS,
  botAvatarBackgroundColor,
  botAvatarBackgroundLabel,
} from '../../lib/botAvatarBackgrounds'
import { applyChange } from '../../components/channels/agentChanges'
import { BOT_AVATARS, botAvatarFile, botAvatarName, newPixelAvatarId } from '../../lib/botAvatars'
import { announceChatTitle } from '../../lib/chatTitleEvents'
import {
  pixelAccessories,
  pixelAnimations,
  pixelFaces,
  pixelShapes,
} from '../../lib/pixel-avatar/engine'

import type { PixelAvatar } from '../../lib/pixel-avatar/engine'
import type { KeyboardEvent, ReactNode } from 'react'

const PRESETS = BOT_AVATARS.map((file) => newPixelAvatarId(botAvatarName(file)))
const COLUMNS = 7
const TRAITS = [
  ['Face', 'face', pixelFaces],
  ['Extra', 'accessory', pixelAccessories],
  ['Motion', 'animation', pixelAnimations],
  ['Shape', 'shape', pixelShapes],
] as const
const TABS = [
  ['characters', 'Characters'],
  ['customize', 'Customize'],
] as const

type Peek = { avatar?: string; background?: string }

const swatch =
  'size-6 rounded-full transition-transform duration-150 hover:scale-110 motion-reduce:transform-none aria-pressed:ring-2 aria-pressed:ring-line-focus aria-pressed:ring-offset-2 aria-pressed:ring-offset-surface-sheet'

function chip(on: boolean) {
  return clsx(
    'h-7 rounded-full px-2.5 text-[12px] transition-colors',
    on
      ? 'bg-state-selected font-medium text-main'
      : 'text-secondary shadow-[inset_0_0_0_1px_rgb(var(--color-line-control))] hover:bg-state-hover',
  )
}

/** "Mint Slime": what a character is, as the production grid titles its tiles. */
function caption(avatar: string) {
  const recipe = resolvePixelAvatar(avatar)

  return `${avatarColors[recipe.color].label} ${pixelShapes[recipe.shape].label}`
}

/** A tint as the stage wears it: softer than the disc behind the face. */
function stage(background: string) {
  return botAvatarBackgroundColor(background)
    ? `rgba(var(--color-avatar-${background}), 0.28)`
    : 'rgba(var(--color-text-base), 0.04)'
}

function Trait({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex items-start gap-3">
      <span className="w-[72px] shrink-0 pt-[5px] text-[12px] text-tertiary">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">{children}</div>
    </div>
  )
}

/** Every ready-made character, as one radio group; arrow keys move through the grid. */
function Characters({
  value,
  onPick,
  onPeek,
}: {
  value: string | undefined
  onPick: (avatar: string) => void
  onPeek: (peek: Peek) => void
}) {
  const tiles = useRef<(HTMLButtonElement | null)[]>([])
  const selected = value && encodePixelAvatar(resolvePixelAvatar(value))
  const current = PRESETS.indexOf(selected ?? '')

  function move(event: KeyboardEvent) {
    const steps: Partial<Record<string, number>> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: COLUMNS,
      ArrowUp: -COLUMNS,
    }
    const step = steps[event.key]

    if (step === undefined) return
    event.preventDefault()
    const index = Math.min(Math.max(Math.max(current, 0) + step, 0), PRESETS.length - 1)

    // Radio groups select as focus moves, so the stage follows the keys.
    onPick(PRESETS[index])
    tiles.current[index]?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label="Character"
      onKeyDown={move}
      className="grid gap-1"
      style={{ gridTemplateColumns: `repeat(${String(COLUMNS)}, minmax(0, 1fr))` }}
    >
      {PRESETS.map((file, index) => (
        <button
          key={file}
          ref={(node) => {
            tiles.current[index] = node
          }}
          type="button"
          role="radio"
          aria-checked={file === selected}
          aria-label={caption(file)}
          title={caption(file)}
          tabIndex={file === selected || (current < 0 && index === 0) ? 0 : -1}
          onPointerEnter={() => onPeek({ avatar: file })}
          onClick={() => onPick(file)}
          className={clsx(
            'group/tile flex aspect-square items-center justify-center rounded-xl outline-none transition-colors focus-visible:ring-2 focus-visible:ring-line-focus',
            file === selected ? 'bg-state-selected ring-1 ring-line-focus' : 'hover:bg-state-hover',
          )}
        >
          <BotAvatarImage
            file={file}
            className="size-8 transition-transform duration-150 ease-out group-hover/tile:-translate-y-0.5 group-hover/tile:scale-110 motion-reduce:transform-none"
          />
        </button>
      ))}
    </div>
  )
}

/** The parts of the picked character, and the tint it stands on. */
function Customize({
  recipe,
  background,
  onAvatar,
  onBackground,
  onPeek,
}: {
  recipe: PixelAvatar
  background: string
  onAvatar: (avatar: string) => void
  onBackground: (background: string) => void
  onPeek: (peek: Peek) => void
}) {
  const changed = (patch: Partial<PixelAvatar>) => encodePixelAvatar({ ...recipe, ...patch })
  const option = (next: string) => ({
    onPointerEnter: () => onPeek({ avatar: next }),
    onClick: () => onAvatar(next),
  })

  return (
    <div className="flex flex-col gap-3 pb-1">
      <Trait label="Color">
        {Object.entries(avatarColors).map(([key, color]) => (
          <button
            key={key}
            type="button"
            aria-label={color.label}
            title={color.label}
            aria-pressed={recipe.color === key}
            {...option(changed({ color: key as PixelAvatar['color'] }))}
            className={swatch}
            style={{ background: color.base, boxShadow: `inset 0 -3px 0 ${color.shade}` }}
          />
        ))}
      </Trait>
      <Trait label="Background">
        {BOT_AVATAR_BACKGROUNDS.map((name) => {
          const color = botAvatarBackgroundColor(name)

          return (
            <button
              key={name}
              type="button"
              aria-label={botAvatarBackgroundLabel(name)}
              title={botAvatarBackgroundLabel(name)}
              aria-pressed={background === name}
              onPointerEnter={() => onPeek({ background: name })}
              onClick={() => onBackground(name)}
              className={clsx(swatch, !color && 'border border-dashed border-line-control')}
              style={color ? { background: color } : undefined}
            />
          )
        })}
      </Trait>
      {TRAITS.map(([label, key, options]) => (
        <Trait key={key} label={label}>
          {Object.entries(options as Record<string, string | { label: string }>).map(
            ([id, each]) => (
              <button
                key={id}
                type="button"
                aria-pressed={recipe[key] === id}
                {...option(changed({ [key]: id }))}
                className={chip(recipe[key] === id)}
              >
                {typeof each === 'string' ? each : each.label}
              </button>
            ),
          )}
        </Trait>
      ))}
      <Trait label="Details">
        {(
          [
            ['blush', 'Blush'],
            ['outline', 'Outline'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={recipe[key]}
            {...option(changed({ [key]: !recipe[key] }))}
            className={chip(recipe[key])}
          >
            {label}
          </button>
        ))}
      </Trait>
    </div>
  )
}

/** Replaces the production Edit Bot dialog: name, face, tint and Chief of Staff, saved together. */
export function EditBotDialog({
  sessionId,
  teamId,
  title,
  onClose,
}: {
  sessionId: string
  teamId: string
  title: string
  onClose: () => void
}) {
  const client = useQueryClient()
  const pick = useAgentAvatarPick(sessionId)
  const listed = useAgentSessions(teamId).data?.find((row) => row.sessionId === sessionId)
  const stored = useAgentAvatarBackground(sessionId) ?? listed?.avatarBackground ?? 'none'
  const photo = trustedAvatarURL(pick)
  const [name, setName] = useState(title)
  const [avatar, setAvatar] = useState(() => (photo ? undefined : botAvatarFile(sessionId, pick)))
  const [background, setBackground] = useState(stored)
  const [peek, setPeek] = useState<Peek>({})
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('characters')
  const [rolls, setRolls] = useState(0)
  const [chief, setChief] = useState<{ was: boolean; now: boolean }>()
  const [saving, setSaving] = useState(false)
  const inFlight = useRef(false)
  const recipe = avatar ? resolvePixelAvatar(avatar) : undefined
  const shown = peek.avatar ?? avatar
  const tint = peek.background ?? background

  useEffect(() => {
    let active = true

    api.agentGetConversation(sessionId, teamId, { messages: 'omit', runtimeState: 'omit' }).then(
      (conversation) => {
        const on = conversation.isChiefOfStaff === true

        if (active) setChief({ was: on, now: on })
      },
      (error: unknown) => {
        if (active) toast.apiError('Could not load Bot settings', error)
      },
    )

    return () => {
      active = false
    }
  }, [sessionId, teamId])

  async function save() {
    const next = name.trim()

    if (!next || inFlight.current) return
    inFlight.current = true
    setSaving(true)
    try {
      if (next !== title) {
        const result = await api.agentRenameConversation(sessionId, next, teamId)

        announceChatTitle({ sessionId, teamId, title: result.title })
      }
      const face = avatar && botAvatarName(avatar)

      // The face and its tint save in one call, so a new tint alone is saved too.
      if (face && (face !== pick || background !== stored))
        await pickAgentAvatar(
          sessionId,
          face,
          () => api.agentSetConversationAvatar(sessionId, face, teamId, background),
          background,
        )
      if (chief && chief.now !== chief.was) {
        await api.agentSetChiefOfStaff(sessionId, teamId, chief.now)
        await setListedChiefOfStaff(client, teamId, sessionId, chief.now)
      }
      applyChange(client, { teamId, sessionId })
      onClose()
    } catch (error) {
      toast.apiError('Could not save the Bot', error)
    } finally {
      inFlight.current = false
      setSaving(false)
    }
  }

  return (
    <Modal open title="Edit Bot" appearance="prompt" width={460} onClose={onClose}>
      <form
        className="titlebar-no-drag"
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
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
                chief?.now
                  ? '-translate-x-[15%] -translate-y-[35%] -rotate-[20deg] opacity-100'
                  : '-translate-x-[15%] -translate-y-[90%] -rotate-[50deg] scale-50 opacity-0',
              )}
            />
          </span>
          <span className="mt-2 h-4 text-[11.5px] text-tertiary">{shown && caption(shown)}</span>
          <Tooltip side="bottom" content="Surprise me">
            <button
              type="button"
              aria-label="Surprise me"
              disabled={saving}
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
            disabled={saving}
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
                disabled={id === 'customize' && !recipe}
                onClick={() => setTab(id)}
                className="rounded-md py-1 text-tertiary transition-colors hover:text-main disabled:opacity-40 aria-selected:bg-surface-sheet aria-selected:font-medium aria-selected:text-main aria-selected:shadow-sm"
              >
                {label}
              </button>
            ))}
          </div>
          <fieldset
            disabled={saving}
            onPointerLeave={() => setPeek({})}
            className="m-0 mt-3 h-[232px] min-w-0 overflow-y-auto border-0 p-0"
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
          <div className="mt-3 flex items-center gap-3 rounded-2xl bg-[rgba(var(--color-text-base),0.04)] p-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-surface-sheet text-main shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
              <Crown className="size-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px] font-medium text-main">Chief of Staff</span>
              <span className="block text-[11.5px] text-tertiary">
                Manages your other Bots, their assignments and routines
              </span>
            </span>
            <Switch
              checked={chief?.now ?? false}
              onChange={(now) => setChief((was) => was && { ...was, now })}
              disabled={!chief || saving}
              label="Chief of Staff"
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 px-5 pt-4 pb-5">
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={saving || !name.trim()}>
            {saving && <Loader2 className="size-3.5 animate-spin" />}
            {saving ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
